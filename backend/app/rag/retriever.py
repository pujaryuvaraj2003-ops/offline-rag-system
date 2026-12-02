from typing import Any, Dict, List, Optional

from app.core.config import settings
from app.database.sqlite import db
from app.database.vector_store import vector_store
from app.rag.embeddings import embedding_service
from app.services.settings_service import settings_service


def _clip_chunk(text: str, max_chars: int = 500) -> str:
    clean = (text or "").strip()
    if len(clean) <= max_chars:
        return clean
    cutoff = clean.rfind(" ", 0, max_chars)
    if cutoff < max_chars // 2:
        cutoff = max_chars
    return clean[:cutoff].rstrip() + "..."


async def retrieve_relevant_chunks(
    query: str,
    top_k: Optional[int] = None,
    similarity_threshold: Optional[float] = None,
    document_ids: Optional[List[str]] = None,
    modality: Optional[str] = None,
) -> Dict[str, Any]:
    cfg = await settings_service.get_all()
    configured_k = int(cfg.get("top_k", settings.TOP_K))
    k = top_k if top_k is not None else min(configured_k, settings.TOP_K)
    k = max(1, min(k, 10))
    threshold = (
        similarity_threshold
        if similarity_threshold is not None
        else float(cfg.get("similarity_threshold", 0.25))
    )
    emb_provider = cfg.get("embedding_provider", "sentence_transformers")

    total_vectors = await vector_store.count()
    if total_vectors == 0:
        return {"total_vectors": 0, "scope_empty": True, "sources": [], "context_text": ""}

    scoped_doc_ids = document_ids
    active_modality = modality.strip().lower() if modality and modality.strip().lower() != "all" else None
    if active_modality and not scoped_doc_ids:
        scoped_doc_ids = await db.get_document_ids_by_modality(active_modality)
        if not scoped_doc_ids:
            return {
                "total_vectors": total_vectors,
                "scope_empty": True,
                "sources": [],
                "context_text": "",
            }

    query_vector = await embedding_service.embed_query(query, provider=emb_provider)
    raw_hits = await vector_store.query(
        query_embedding=query_vector,
        top_k=k,
        document_ids=scoped_doc_ids,
    )

    # Enrich modality from SQLite for legacy chunks lacking modality metadata
    doc_modality_cache: Dict[str, str] = {}
    filtered = [hit for hit in raw_hits if hit["score"] >= threshold]
    sources: List[Dict[str, Any]] = []
    context_blocks: List[str] = []

    for idx, hit in enumerate(filtered, start=1):
        meta = hit.get("metadata") or {}
        doc_id = meta.get("document_id", "")
        page_raw = meta.get("page_number", -1)
        page_num = int(page_raw) if isinstance(page_raw, (int, float)) and int(page_raw) > 0 else None
        heading = meta.get("section_heading") or None
        filename = meta.get("filename", "Unknown document")
        file_type = meta.get("file_type", "")
        chunk_index = int(meta.get("chunk_index", 0))
        content_type = meta.get("content_type", "text")
        hit_modality = meta.get("modality")
        if not hit_modality and doc_id:
            if doc_id not in doc_modality_cache:
                doc_row = await db.get_document(doc_id)
                doc_modality_cache[doc_id] = doc_row["modality"] if doc_row else "document"
            hit_modality = doc_modality_cache[doc_id]

        loc_parts = [filename]
        if page_num is not None:
            loc_parts.append(f"Page {page_num}")
        if heading:
            loc_parts.append(f"Section: {heading}")
        header_label = " | ".join(loc_parts)

        clipped_text = _clip_chunk(hit["text"], settings.RAG_CONTEXT_CHUNK_CHARS)
        context_blocks.append(f"[Source {idx}: {header_label}]\n{clipped_text}")
        sources.append(
            {
                "document_id": doc_id,
                "filename": filename,
                "file_type": file_type,
                "modality": hit_modality or "document",
                "page_number": page_num,
                "section_heading": heading,
                "chunk_index": chunk_index,
                "score": hit["score"],
                "excerpt": hit["text"],
                "metadata": {
                    "content_type": content_type,
                    "chunk_id": hit["id"],
                },
            }
        )

    return {
        "total_vectors": total_vectors,
        "scope_empty": False,
        "sources": sources,
        "context_text": "\n\n---\n\n".join(context_blocks),
    }
