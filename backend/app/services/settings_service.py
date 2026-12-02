from typing import Any, Dict
from app.core.config import settings
from app.database.sqlite import db


class SettingsService:
    def __init__(self) -> None:
        self._cache: Dict[str, Any] = {}

    async def load(self) -> Dict[str, Any]:
        stored = await db.get_all_settings()
        merged = {
            "llm_model": settings.DEFAULT_LLM_MODEL,
            "vision_model": settings.DEFAULT_VISION_MODEL,
            "enable_vision_captioning": settings.ENABLE_VISION_CAPTIONING,
            "vision_ocr_skip_chars": settings.VISION_OCR_SKIP_CHARS,
            "video_max_keyframes": settings.VIDEO_MAX_KEYFRAMES,
            "video_frame_max_width": settings.VIDEO_FRAME_MAX_WIDTH,
            "target_language": settings.effective_target_language,
            "translation_provider": (settings.TRANSLATION_PROVIDER or "api").strip().lower(),
            "translator_api_url": settings.TRANSLATOR_API_URL,
            "translator_api_key": settings.effective_translator_api_key,
            "temperature": settings.LLM_TEMPERATURE,
            "max_tokens": settings.LLM_MAX_TOKENS,
            "embedding_provider": settings.EMBEDDING_PROVIDER,
            "embedding_model": settings.EMBEDDING_MODEL,
            "chunk_size": settings.CHUNK_SIZE,
            "chunk_overlap": settings.CHUNK_OVERLAP,
            "top_k": settings.TOP_K,
            "similarity_threshold": settings.SIMILARITY_THRESHOLD,
            "max_upload_size_mb": settings.MAX_UPLOAD_SIZE_MB,
            "batch_embedding_size": settings.EMBEDDING_BATCH_SIZE,
        }
        merged.update(stored)
        self._cache = merged
        return merged

    async def get_all(self) -> Dict[str, Any]:
        if not self._cache:
            return await self.load()
        return dict(self._cache)

    async def get(self, key: str, default: Any = None) -> Any:
        data = await self.get_all()
        return data.get(key, default)

    async def update(self, updates: Dict[str, Any]) -> Dict[str, Any]:
        clean = {k: v for k, v in updates.items() if v is not None}
        if clean:
            await db.set_settings(clean)
            if not self._cache:
                await self.load()
            self._cache.update(clean)
        return await self.get_all()


settings_service = SettingsService()
