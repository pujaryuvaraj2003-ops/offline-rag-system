import hashlib
import re
import uuid
from pathlib import Path
from typing import List, Optional
from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse

from app.core.config import (
    MIME_EXTENSION_MAP,
    SUPPORTED_EXTENSIONS,
    infer_modality,
    settings,
)
from app.core.languages import get_language_label
from app.core.logging import logger
from app.database.sqlite import db
from app.database.vector_store import vector_store
from app.ingestion.pipeline import ingestion_pipeline
from app.schemas.document import (
    DocumentDetailOut,
    DocumentListResponse,
    DocumentOut,
    ProcessingLogOut,
    UploadFileResult,
    UploadResponse,
)
from app.schemas.translate import DocumentTranslateRequest, TranslateResponse
from app.services.settings_service import settings_service
from app.services.translator import translation_service

router = APIRouter(prefix="/api/documents", tags=["documents"])


def _sanitize_filename(raw_name: Optional[str]) -> str:
    base = Path(raw_name or "document").name
    cleaned = re.sub(r"[^A-Za-z0-9._\- ]+", "_", base).strip(" .")
    return cleaned or "document"


@router.post("/upload", response_model=UploadResponse)
async def upload_documents(
    files: List[UploadFile] = File(...),
    modality: Optional[str] = Form(default=None),
    transcript_hint: Optional[str] = Form(default=None),
):
    cfg = await settings_service.get_all()
    max_mb = int(cfg.get("max_upload_size_mb", settings.MAX_UPLOAD_SIZE_MB))
    max_bytes = max_mb * 1024 * 1024

    results: List[UploadFileResult] = []
    queued = 0
    duplicates = 0
    rejected = 0

    for file in files:
        safe_name = _sanitize_filename(file.filename)
        ext = Path(safe_name).suffix.lower()

        if ext not in SUPPORTED_EXTENSIONS:
            rejected += 1
            results.append(
                UploadFileResult(
                    filename=safe_name,
                    modality="document",
                    status="rejected",
                    message=f"Unsupported file format '{ext or 'none'}'.",
                )
            )
            await file.close()
            continue

        resolved_modality = infer_modality(ext.lstrip("."), modality)
        doc_id = str(uuid.uuid4())
        target_path = settings.upload_path / f"{doc_id}_{safe_name}"
        hasher = hashlib.sha256()
        total_size = 0
        oversized = False

        try:
            with open(target_path, "wb") as out_f:
                while True:
                    chunk = await file.read(1024 * 256)
                    if not chunk:
                        break
                    total_size += len(chunk)
                    if total_size > max_bytes:
                        oversized = True
                        break
                    hasher.update(chunk)
                    out_f.write(chunk)
        finally:
            await file.close()

        if oversized:
            target_path.unlink(missing_ok=True)
            rejected += 1
            results.append(
                UploadFileResult(
                    filename=safe_name,
                    modality=resolved_modality,
                    status="rejected",
                    message=f"File exceeds the maximum limit of {max_mb} MB.",
                )
            )
            continue

        if total_size == 0:
            target_path.unlink(missing_ok=True)
            rejected += 1
            results.append(
                UploadFileResult(
                    filename=safe_name,
                    modality=resolved_modality,
                    status="rejected",
                    message="Uploaded file is empty (0 bytes).",
                )
            )
            continue

        file_hash = hasher.hexdigest()
        existing = await db.get_document_by_hash(file_hash)
        if existing:
            target_path.unlink(missing_ok=True)
            duplicates += 1
            results.append(
                UploadFileResult(
                    filename=safe_name,
                    document_id=existing["id"],
                    modality=existing["modality"],
                    status="duplicate",
                    message=f"Duplicate of '{existing['filename']}' (already in knowledge base).",
                )
            )
            continue

        init_meta = {"transcript_hint": transcript_hint.strip()} if transcript_hint and transcript_hint.strip() else {}
        await db.create_document(
            doc_id=doc_id,
            filename=safe_name,
            stored_path=str(target_path),
            file_type=ext.lstrip("."),
            file_size=total_size,
            file_hash=file_hash,
            modality=resolved_modality,
            initial_metadata=init_meta,
        )
        ingestion_pipeline.enqueue(doc_id)
        queued += 1
        results.append(
            UploadFileResult(
                filename=safe_name,
                document_id=doc_id,
                modality=resolved_modality,
                status="queued",
                message="Uploaded and queued for local processing.",
            )
        )

    return UploadResponse(
        results=results,
        queued_count=queued,
        duplicate_count=duplicates,
        rejected_count=rejected,
    )


@router.get("", response_model=DocumentListResponse)
async def list_documents(
    search: Optional[str] = Query(default=None),
    file_type: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    modality: Optional[str] = Query(default=None),
    sort_by: str = Query(default="created_at"),
    sort_order: str = Query(default="desc"),
):
    docs = await db.list_documents(
        search=search,
        file_type=file_type,
        status=status,
        modality=modality,
        sort_by=sort_by,
        sort_order=sort_order,
    )
    stats = await db.get_document_stats()
    mod_stats = await db.get_modality_stats()
    return DocumentListResponse(
        documents=[DocumentOut(**d) for d in docs],
        total=stats["total_documents"],
        ready_count=stats["indexed_documents"],
        total_chunks=stats["total_chunks"],
        modality_counts={k: v["total"] for k, v in mod_stats.items()},
    )


@router.get("/{doc_id}", response_model=DocumentDetailOut)
async def get_document_details(doc_id: str):
    doc = await db.get_document(doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    logs = await db.get_processing_logs(doc_id)
    sample_chunks = []
    extracted_text = ""
    if doc["status"] == "Ready":
        chunks = await vector_store.get_document_chunks(doc_id, limit=40)
        sample_chunks = chunks[:8]
        extracted_text = "\n\n".join(c["text"] for c in chunks if c.get("text"))
    return DocumentDetailOut(
        **doc,
        logs=[ProcessingLogOut(**l) for l in logs],
        sample_chunks=sample_chunks,
        extracted_text=extracted_text,
    )


@router.get("/{doc_id}/file")
async def get_document_file(doc_id: str):
    doc = await db.get_document(doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    stored = Path(doc["stored_path"]).resolve()
    upload_root = settings.upload_path.resolve()
    if upload_root not in stored.parents or not stored.exists():
        raise HTTPException(status_code=404, detail="Source file not found on disk")
    ext = "." + doc["file_type"].lower().lstrip(".")
    media_type = MIME_EXTENSION_MAP.get(ext, "application/octet-stream")
    return FileResponse(path=str(stored), media_type=media_type, filename=doc["filename"])


@router.post("/{doc_id}/translate", response_model=TranslateResponse)
async def translate_document_content(doc_id: str, payload: DocumentTranslateRequest):
    doc = await db.get_document(doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    if doc["status"] != "Ready":
        raise HTTPException(status_code=400, detail="Document must be indexed (Ready) before translating.")

    chunks = await vector_store.get_document_chunks(doc_id, limit=25)
    source_text = "\n\n".join(c["text"] for c in chunks if c.get("text"))[:9000].strip()
    if not source_text:
        raise HTTPException(status_code=400, detail="No extracted text available to translate.")

    cfg = await settings_service.get_all()
    chosen_model = payload.model or cfg.get("llm_model", settings.DEFAULT_LLM_MODEL)

    try:
        if payload.summarize:
            translated, model_used, cached, provider_used = await translation_service.summarize_and_translate(
                text=source_text,
                target_language=payload.target_language,
                model=chosen_model,
            )
            return TranslateResponse(
                translated_text=translated,
                target_language=payload.target_language,
                target_language_label=get_language_label(payload.target_language),
                model_used=model_used,
                cached=cached,
                provider_used=provider_used,
            )

        translated, model_used, cached, provider_used = await translation_service.translate(
            text=source_text,
            target_language=payload.target_language,
            model=chosen_model,
            preserve_citations=False,
        )
        return TranslateResponse(
            translated_text=translated,
            target_language=payload.target_language,
            target_language_label=get_language_label(payload.target_language),
            model_used=model_used,
            cached=cached,
            provider_used=provider_used,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Document translation failed: {exc}")


@router.post("/{doc_id}/retry", response_model=DocumentOut)
async def retry_document(doc_id: str):
    doc = await db.get_document(doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    if doc["status"] in ("Processing", "Extracting", "Embedding", "Indexing"):
        raise HTTPException(status_code=409, detail="Document is already being processed.")

    await db.update_document_status(
        doc_id,
        status="Uploaded",
        status_detail="Re-queued for processing",
        log_message="User triggered retry.",
    )
    ingestion_pipeline.enqueue(doc_id)
    updated = await db.get_document(doc_id)
    return DocumentOut(**updated)


@router.delete("/{doc_id}")
async def delete_document(doc_id: str):
    doc = await db.get_document(doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    ingestion_pipeline.cancel(doc_id)

    try:
        await vector_store.delete_document(doc_id)
    except Exception as exc:
        logger.warning("Failed to remove vectors for %s: %s", doc_id, exc)

    stored_path = Path(doc["stored_path"])
    if stored_path.exists():
        try:
            stored_path.unlink()
        except Exception as exc:
            logger.warning("Failed to delete uploaded file %s: %s", stored_path, exc)

    await db.delete_document(doc_id)
    return {"deleted": True, "id": doc_id, "filename": doc["filename"]}
