from fastapi import APIRouter

from app.core.config import settings
from app.database.sqlite import db
from app.database.vector_store import vector_store
from app.ingestion.extractor import detect_ocr_availability
from app.ingestion.media import detect_speech_availability
from app.rag.embeddings import embedding_service
from app.rag.llm import ollama_client
from app.schemas.system import ServiceCheck, SystemHealthResponse
from app.services.settings_service import settings_service

router = APIRouter(prefix="/api", tags=["health"])


@router.get("/health", response_model=SystemHealthResponse)
async def get_system_health():
    cfg = await settings_service.get_all()
    selected_llm = cfg.get("llm_model", settings.DEFAULT_LLM_MODEL)
    selected_vision = cfg.get("vision_model", settings.DEFAULT_VISION_MODEL)
    emb_provider = cfg.get("embedding_provider", settings.EMBEDDING_PROVIDER)

    ollama_info = await ollama_client.list_models()
    ollama_ok = ollama_info["available"]
    installed_names = {m["name"] for m in ollama_info["models"]}

    def model_present(name: str) -> bool:
        if not name:
            return False
        return name in installed_names or (":" not in name and f"{name}:latest" in installed_names)

    llm_ok = ollama_ok and model_present(selected_llm)
    vision_ok = ollama_ok and model_present(selected_vision)

    ocr_ok, ocr_detail = detect_ocr_availability()
    speech_ok, speech_detail = detect_speech_availability()
    emb_status = embedding_service.get_status(provider=emb_provider)
    vdb_status = vector_store.health_check()
    doc_stats = await db.get_document_stats()
    mod_stats = await db.get_modality_stats()
    sessions = await db.list_sessions()

    ollama_check = ServiceCheck(
        name="Ollama",
        status="online" if ollama_ok else "offline",
        detail=(
            f"Connected ({len(installed_names)} model(s) installed)"
            if ollama_ok
            else (ollama_info["error"] or "Ollama unreachable")
        ),
    )

    llm_check = ServiceCheck(
        name="Local LLM",
        status="online" if llm_ok else ("unavailable" if ollama_ok else "offline"),
        detail=(
            f"{selected_llm} ready"
            if llm_ok
            else (
                f"Model '{selected_llm}' not found. Run: ollama pull {selected_llm}"
                if ollama_ok
                else "Waiting for Ollama service"
            )
        ),
    )

    vision_check = ServiceCheck(
        name="Vision Model",
        status="online" if vision_ok else "unavailable",
        detail=(
            f"{selected_vision} ready"
            if vision_ok
            else (
                f"Model '{selected_vision}' not installed. Run: ollama pull {selected_vision}"
                if ollama_ok
                else "Ollama offline"
            )
        ),
    )

    ocr_check = ServiceCheck(
        name="OCR Engine",
        status="online" if ocr_ok else "unavailable",
        detail=ocr_detail,
    )

    speech_check = ServiceCheck(
        name="Speech / Audio",
        status="online" if speech_ok else "unavailable",
        detail=speech_detail,
    )

    emb_check = ServiceCheck(
        name="Embedding Model",
        status=emb_status["status"],
        detail=emb_status["detail"],
    )

    vdb_check = ServiceCheck(
        name="Vector Database",
        status=vdb_status["status"],
        detail=vdb_status["detail"],
    )

    backend_check = ServiceCheck(
        name="Backend API",
        status="online",
        detail=f"FastAPI v{settings.APP_VERSION} running locally",
    )

    overall = (
        "healthy"
        if (llm_ok and emb_check.status == "online" and vdb_check.status == "online")
        else "degraded"
    )

    return SystemHealthResponse(
        status=overall,
        app_name=settings.APP_NAME,
        version=settings.APP_VERSION,
        offline_mode=True,
        backend=backend_check,
        ollama=ollama_check,
        llm=llm_check,
        vision=vision_check,
        ocr=ocr_check,
        speech=speech_check,
        embeddings=emb_check,
        vector_db=vdb_check,
        stats={
            **doc_stats,
            "modality_stats": mod_stats,
            "conversation_count": len(sessions),
            "vector_count": vector_store.count_sync() if vdb_check.status == "online" else 0,
        },
    )
