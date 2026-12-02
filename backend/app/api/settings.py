from fastapi import APIRouter

from app.core.config import SUPPORTED_EXTENSIONS, settings
from app.core.languages import SUPPORTED_LANGUAGES
from app.database.sqlite import db
from app.database.vector_store import vector_store
from app.ingestion.extractor import detect_ocr_availability
from app.ingestion.media import detect_speech_availability
from app.rag.embeddings import embedding_service
from app.rag.llm import ollama_client
from app.schemas.settings import AppSettingsOut, AppSettingsUpdate, LanguageInfo
from app.services.settings_service import settings_service

router = APIRouter(prefix="/api/settings", tags=["settings"])


async def _build_settings_response() -> AppSettingsOut:
    cfg = await settings_service.get_all()
    ocr_ok, ocr_detail = detect_ocr_availability()
    speech_ok, speech_detail = detect_speech_availability()
    vision_model = cfg.get("vision_model", settings.DEFAULT_VISION_MODEL)
    vision_ok = await ollama_client.is_model_installed(vision_model)
    emb_provider = cfg.get("embedding_provider", settings.EMBEDDING_PROVIDER)
    emb_info = embedding_service.get_status(provider=emb_provider)
    vdb_info = vector_store.health_check()
    doc_stats = await db.get_document_stats()
    mod_stats = await db.get_modality_stats()

    return AppSettingsOut(
        llm_model=cfg.get("llm_model", settings.DEFAULT_LLM_MODEL),
        vision_model=vision_model,
        enable_vision_captioning=bool(cfg.get("enable_vision_captioning", settings.ENABLE_VISION_CAPTIONING)),
        vision_ocr_skip_chars=int(cfg.get("vision_ocr_skip_chars", settings.VISION_OCR_SKIP_CHARS)),
        video_max_keyframes=int(cfg.get("video_max_keyframes", settings.VIDEO_MAX_KEYFRAMES)),
        video_frame_max_width=int(cfg.get("video_frame_max_width", settings.VIDEO_FRAME_MAX_WIDTH)),
        target_language=cfg.get("target_language", settings.effective_target_language),
        translation_provider=(cfg.get("translation_provider", settings.TRANSLATION_PROVIDER) or "api").lower(),
        translator_api_url=cfg.get("translator_api_url", settings.TRANSLATOR_API_URL) or settings.TRANSLATOR_API_URL,
        translator_api_configured=bool((cfg.get("translator_api_key") or settings.effective_translator_api_key or "").strip()),
        temperature=float(cfg.get("temperature", settings.LLM_TEMPERATURE)),
        max_tokens=int(cfg.get("max_tokens", settings.LLM_MAX_TOKENS)),
        embedding_provider=emb_info.get("provider", emb_provider),
        embedding_model=emb_info["model"],
        embedding_dimension=emb_info["dimension"],
        embedding_status=emb_info["status"],
        chunk_size=int(cfg.get("chunk_size", settings.CHUNK_SIZE)),
        chunk_overlap=int(cfg.get("chunk_overlap", settings.CHUNK_OVERLAP)),
        top_k=int(cfg.get("top_k", settings.TOP_K)),
        similarity_threshold=float(cfg.get("similarity_threshold", settings.SIMILARITY_THRESHOLD)),
        max_upload_size_mb=int(cfg.get("max_upload_size_mb", settings.MAX_UPLOAD_SIZE_MB)),
        batch_embedding_size=int(cfg.get("batch_embedding_size", settings.EMBEDDING_BATCH_SIZE)),
        supported_formats=sorted(ext.lstrip(".").upper() for ext in SUPPORTED_EXTENSIONS),
        supported_languages=[LanguageInfo(**lang) for lang in SUPPORTED_LANGUAGES],
        ocr_available=ocr_ok,
        ocr_detail=ocr_detail,
        vision_available=vision_ok,
        vision_detail=(
            f"{vision_model} installed & active"
            if vision_ok
            else f"'{vision_model}' not installed in Ollama"
        ),
        speech_available=speech_ok,
        speech_detail=speech_detail,
        vector_store_path=str(settings.vector_store_path),
        vector_store_status=vdb_info["status"],
        indexed_document_count=doc_stats["indexed_documents"],
        total_chunk_count=doc_stats["total_chunks"],
        modality_stats=mod_stats,
        app_version=settings.APP_VERSION,
    )


@router.get("", response_model=AppSettingsOut)
async def get_settings():
    return await _build_settings_response()


@router.put("", response_model=AppSettingsOut)
async def update_settings(payload: AppSettingsUpdate):
    updates = payload.model_dump(exclude_none=True)
    if "chunk_overlap" in updates and "chunk_size" in updates:
        if updates["chunk_overlap"] >= updates["chunk_size"]:
            updates["chunk_overlap"] = max(0, updates["chunk_size"] // 4)
    await settings_service.update(updates)
    return await _build_settings_response()
