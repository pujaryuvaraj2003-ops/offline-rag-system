from fastapi import APIRouter, HTTPException

from app.core.languages import SUPPORTED_LANGUAGES, get_language_label
from app.schemas.translate import TranslateRequest, TranslateResponse
from app.services.translator import translation_service

router = APIRouter(prefix="/api", tags=["translation"])


@router.get("/languages")
async def list_languages():
    return {"languages": SUPPORTED_LANGUAGES}


@router.post("/translate", response_model=TranslateResponse)
async def translate_text(payload: TranslateRequest):
    try:
        translated, model_used, cached, provider_used = await translation_service.translate(
            text=payload.text,
            target_language=payload.target_language,
            source_language=payload.source_language or "auto",
            model=payload.model,
            preserve_citations=payload.preserve_citations,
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
        raise HTTPException(status_code=500, detail=f"Translation failed: {exc}")
