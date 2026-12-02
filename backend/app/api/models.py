from fastapi import APIRouter

from app.core.config import settings
from app.rag.llm import ollama_client
from app.schemas.system import ModelsListResponse, OllamaModelInfo
from app.services.settings_service import settings_service

router = APIRouter(prefix="/api/models", tags=["models"])


@router.get("", response_model=ModelsListResponse)
async def list_models():
    cfg = await settings_service.get_all()
    selected_llm = cfg.get("llm_model", settings.DEFAULT_LLM_MODEL)
    selected_vision = cfg.get("vision_model", settings.DEFAULT_VISION_MODEL)

    info = await ollama_client.list_models()
    models = [OllamaModelInfo(**m) for m in info["models"]]
    names = {m.name for m in models}

    def has_model(target: str) -> bool:
        return target in names or (":" not in target and f"{target}:latest" in names)

    return ModelsListResponse(
        ollama_available=info["available"],
        selected_llm=selected_llm,
        selected_vision_model=selected_vision,
        selected_llm_installed=info["available"] and has_model(selected_llm),
        selected_vision_installed=info["available"] and has_model(selected_vision),
        models=models,
        error=info["error"],
    )
