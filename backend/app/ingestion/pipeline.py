import asyncio
from pathlib import Path
from typing import Dict

from app.core.config import settings
from app.core.logging import logger
from app.database.sqlite import db
from app.database.vector_store import vector_store
from app.ingestion.chunker import build_chunks
from app.ingestion.extractor import extract_document
from app.rag.embeddings import embedding_service
from app.services.settings_service import settings_service


class IngestionPipeline:
    def __init__(self) -> None:
        self._semaphore = asyncio.Semaphore(settings.MAX_CONCURRENT_JOBS)
        self._active_tasks: Dict[str, asyncio.Task] = {}

    def enqueue(self, document_id: str) -> None:
        existing = self._active_tasks.get(document_id)
        if existing and not existing.done():
            return
        task = asyncio.create_task(self._run_document_job(document_id))
        self._active_tasks[document_id] = task
        task.add_done_callback(lambda _: self._active_tasks.pop(document_id, None))

    def cancel(self, document_id: str) -> None:
        task = self._active_tasks.get(document_id)
        if task and not task.done():
            task.cancel()

    async def _run_document_job(self, document_id: str) -> None:
        async with self._semaphore:
            doc = await db.get_document(document_id)
            if not doc:
                return

            file_path = Path(doc["stored_path"])
            if not file_path.exists():
                await db.update_document_status(
                    document_id,
                    status="Failed",
                    status_detail="Stored file missing",
                    error_message="Uploaded source file could not be found on disk.",
                    log_level="ERROR",
                    log_message="Source file missing on disk.",
                )
                return

            try:
                cfg = await settings_service.get_all()
                vision_model = cfg.get("vision_model") or settings.DEFAULT_VISION_MODEL
                enable_vision = bool(cfg.get("enable_vision_captioning", settings.ENABLE_VISION_CAPTIONING))
                vision_ocr_skip_chars = int(cfg.get("vision_ocr_skip_chars", settings.VISION_OCR_SKIP_CHARS))
                video_max_keyframes = int(cfg.get("video_max_keyframes", settings.VIDEO_MAX_KEYFRAMES))
                video_frame_max_width = int(cfg.get("video_frame_max_width", settings.VIDEO_FRAME_MAX_WIDTH))
                chunk_size = int(cfg.get("chunk_size", settings.CHUNK_SIZE))
                chunk_overlap = int(cfg.get("chunk_overlap", settings.CHUNK_OVERLAP))
                batch_size = int(cfg.get("batch_embedding_size", settings.EMBEDDING_BATCH_SIZE))
                emb_provider = cfg.get("embedding_provider", settings.EMBEDDING_PROVIDER)

                # Stage 1: Processing / Validation
                await db.update_document_status(
                    document_id,
                    status="Processing",
                    status_detail="Validating file and preparing extractor",
                    log_message="Started document processing pipeline.",
                )

                # Clear any previous vectors on retry
                await vector_store.delete_document(document_id)

                # Stage 2: Extracting (with live progress detail updates)
                async def on_extract_progress(detail: str) -> None:
                    await db.update_document_status(
                        document_id,
                        status="Extracting",
                        status_detail=detail,
                    )

                await db.update_document_status(
                    document_id,
                    status="Extracting",
                    status_detail=f"Extracting content from {doc['file_type'].upper()}",
                    log_message="Extracting text, structure, OCR, speech, and visual context.",
                )
                extracted = await extract_document(
                    file_path=file_path,
                    file_type=doc["file_type"],
                    vision_model=vision_model,
                    modality=doc.get("modality"),
                    initial_metadata=doc.get("metadata"),
                    enable_vision=enable_vision,
                    vision_ocr_skip_chars=vision_ocr_skip_chars,
                    video_max_keyframes=video_max_keyframes,
                    video_frame_max_width=video_frame_max_width,
                    progress_cb=on_extract_progress,
                )
                for note in extracted.notes:
                    await db.add_processing_log(document_id, "Extracting", "WARN", note)

                # Chunking
                chunks = build_chunks(
                    document_id=document_id,
                    filename=doc["filename"],
                    file_type=doc["file_type"],
                    segments=extracted.segments,
                    chunk_size=chunk_size,
                    chunk_overlap=chunk_overlap,
                    modality=doc.get("modality", "document"),
                )
                if not chunks:
                    raise ValueError("Document extraction produced zero indexable chunks.")

                await db.add_processing_log(
                    document_id,
                    "Extracting",
                    "INFO",
                    f"Extracted {len(extracted.segments)} segment(s) and created {len(chunks)} chunk(s).",
                )

                # Stage 3: Embedding
                await db.update_document_status(
                    document_id,
                    status="Embedding",
                    status_detail=f"Generating local embeddings for {len(chunks)} chunks",
                    log_message=f"Generating embeddings via {emb_provider} (batch_size={batch_size}).",
                )
                texts = [c.text for c in chunks]
                embeddings = await embedding_service.embed_texts(
                    texts,
                    provider=emb_provider,
                    batch_size=batch_size,
                )

                # Stage 4: Indexing
                await db.update_document_status(
                    document_id,
                    status="Indexing",
                    status_detail="Writing vectors and metadata to ChromaDB",
                    log_message="Storing vectors and metadata into persistent ChromaDB.",
                )
                await vector_store.add_chunks(
                    ids=[c.chunk_id for c in chunks],
                    texts=texts,
                    embeddings=embeddings,
                    metadatas=[c.metadata for c in chunks],
                )

                # Stage 5: Ready
                await db.update_document_status(
                    document_id,
                    status="Ready",
                    status_detail=f"Indexed {len(chunks)} chunks",
                    chunk_count=len(chunks),
                    page_count=extracted.page_count,
                    has_ocr=extracted.has_ocr,
                    has_vision=extracted.has_vision,
                    metadata=extracted.metadata,
                    log_message=f"Document ready for semantic retrieval ({len(chunks)} chunks).",
                )
                logger.info("Document %s (%s) indexed successfully: %d chunks", document_id, doc["filename"], len(chunks))

            except Exception as exc:
                logger.exception("Document %s (%s) failed processing", document_id, doc["filename"])
                await db.update_document_status(
                    document_id,
                    status="Failed",
                    status_detail="Processing failed",
                    error_message=str(exc),
                    log_level="ERROR",
                    log_message=f"Pipeline failed: {exc}",
                )


ingestion_pipeline = IngestionPipeline()
