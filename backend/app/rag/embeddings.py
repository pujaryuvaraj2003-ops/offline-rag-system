import asyncio
from typing import Any, List, Optional, Tuple
import httpx
import numpy as np

from app.core.config import settings
from app.core.logging import logger
from app.rag.llm import ollama_client


class EmbeddingService:
    """Singleton embedding generator using local SentenceTransformers or local Ollama embeddings."""

    def __init__(self) -> None:
        self._st_model = None
        self._st_model_name: Optional[str] = None
        self._active_provider: str = settings.EMBEDDING_PROVIDER
        self._active_model: str = settings.EMBEDDING_MODEL
        self._dimension: Optional[int] = None
        self._status: str = "not_initialized"
        self._error: Optional[str] = None
        self._fallback_note: Optional[str] = None
        self._lock = asyncio.Lock()

    def _load_sentence_transformer_sync(self, model_name: str) -> Tuple[Any, int]:
        from sentence_transformers import SentenceTransformer

        try:
            model = SentenceTransformer(model_name, local_files_only=True)
        except Exception:
            logger.info("Cached model not found offline for %s; attempting local/hub load", model_name)
            model = SentenceTransformer(model_name)

        dim = model.get_sentence_embedding_dimension()
        return model, int(dim)

    async def _probe_ollama_embedding(self, model_name: str) -> Optional[int]:
        try:
            info = await ollama_client.list_models()
            if not info["available"]:
                return None
            names = {m["name"] for m in info["models"]}
            target = model_name
            if target not in names:
                if ":" not in target and f"{target}:latest" in names:
                    target = f"{target}:latest"
                else:
                    # Pick any installed embedding model in Ollama if available
                    emb_models = [m["name"] for m in info["models"] if m.get("is_embedding")]
                    if not emb_models:
                        return None
                    target = emb_models[0]

            vectors = await self._encode_ollama(["LocalMind embedding probe"], target)
            if vectors and len(vectors[0]) > 0:
                self._active_model = target
                return len(vectors[0])
            return None
        except Exception as exc:
            logger.warning("Ollama embedding probe failed: %s", exc)
            return None

    async def initialize(self, model_name: Optional[str] = None, provider: Optional[str] = None) -> None:
        requested_provider = provider or settings.EMBEDDING_PROVIDER
        target_st = model_name or settings.EMBEDDING_MODEL

        async with self._lock:
            if requested_provider == "ollama":
                self._status = "loading"
                dim = await self._probe_ollama_embedding(settings.OLLAMA_EMBEDDING_MODEL)
                if dim:
                    self._active_provider = "ollama"
                    self._dimension = dim
                    self._status = "online"
                    self._error = None
                    self._fallback_note = None
                    logger.info("Ollama embedding model '%s' ready (dim=%d)", self._active_model, dim)
                    return
                self._status = "offline"
                self._error = f"Ollama embedding model '{settings.OLLAMA_EMBEDDING_MODEL}' unavailable"
                return

            if self._st_model is not None and self._st_model_name == target_st:
                self._active_provider = "sentence_transformers"
                self._active_model = target_st
                self._status = "online"
                return

            try:
                self._status = "loading"
                model, dim = await asyncio.to_thread(self._load_sentence_transformer_sync, target_st)
                self._st_model = model
                self._st_model_name = target_st
                self._active_provider = "sentence_transformers"
                self._active_model = target_st
                self._dimension = dim
                self._status = "online"
                self._error = None
                self._fallback_note = None
                logger.info("SentenceTransformers model '%s' loaded (dim=%d)", target_st, dim)
                return
            except Exception as exc:
                st_err = str(exc) or type(exc).__name__
                logger.warning("SentenceTransformers '%s' failed to load (%s); checking Ollama embedding fallback", target_st, st_err)

                # Automatic local fallback to Ollama embedding model (e.g., nomic-embed-text)
                dim = await self._probe_ollama_embedding(settings.OLLAMA_EMBEDDING_MODEL)
                if dim:
                    self._active_provider = "ollama"
                    self._dimension = dim
                    self._status = "online"
                    self._error = None
                    self._fallback_note = (
                        f"Using local Ollama '{self._active_model}' (SentenceTransformers unavailable: {st_err[:120]})"
                    )
                    logger.info("Fell back to local Ollama embedding '%s' (dim=%d)", self._active_model, dim)
                    return

                self._status = "offline"
                self._error = st_err
                logger.error("No local embedding backend available: %s", st_err)

    def _encode_st_sync(self, texts: List[str], batch_size: int) -> List[List[float]]:
        vectors = self._st_model.encode(
            texts,
            batch_size=batch_size,
            normalize_embeddings=True,
            show_progress_bar=False,
            convert_to_numpy=True,
        )
        arr = np.asarray(vectors, dtype=np.float32)
        if arr.ndim == 1:
            arr = arr.reshape(1, -1)
        if self._dimension and arr.shape[1] != self._dimension:
            raise ValueError(f"Embedding dimension mismatch: expected {self._dimension}, got {arr.shape[1]}")
        return arr.tolist()

    async def _encode_ollama(self, texts: List[str], model_name: str) -> List[List[float]]:
        async with httpx.AsyncClient(timeout=120.0) as client:
            resp = await client.post(
                f"{settings.OLLAMA_BASE_URL}/api/embed",
                json={"model": model_name, "input": texts, "keep_alive": "15m"},
            )
            resp.raise_for_status()
            data = resp.json()
            embeddings = data.get("embeddings") or []
            if not embeddings:
                raise RuntimeError("Ollama returned empty embeddings")
            arr = np.asarray(embeddings, dtype=np.float32)
            norms = np.linalg.norm(arr, axis=1, keepdims=True)
            norms[norms == 0] = 1.0
            arr = arr / norms
            self._dimension = int(arr.shape[1])
            return arr.tolist()

    async def embed_texts(
        self,
        texts: List[str],
        provider: Optional[str] = None,
        batch_size: int = 32,
    ) -> List[List[float]]:
        if not texts:
            return []

        if self._status != "online":
            await self.initialize(provider=provider)

        if self._status != "online":
            raise RuntimeError(f"Embedding model unavailable: {self._error or 'not loaded'}")

        active_provider = self._active_provider
        if provider == "ollama" and self._active_provider != "ollama":
            await self.initialize(provider="ollama")
            active_provider = self._active_provider

        if active_provider == "ollama":
            model_to_use = self._active_model or settings.OLLAMA_EMBEDDING_MODEL
            results: List[List[float]] = []
            for i in range(0, len(texts), batch_size):
                batch = texts[i : i + batch_size]
                results.extend(await self._encode_ollama(batch, model_to_use))
            return results

        return await asyncio.to_thread(self._encode_st_sync, texts, batch_size)

    async def embed_query(self, query: str, provider: Optional[str] = None) -> List[float]:
        vectors = await self.embed_texts([query], provider=provider, batch_size=1)
        if not vectors:
            raise RuntimeError("Failed to generate query embedding")
        return vectors[0]

    def get_status(self, provider: Optional[str] = None) -> dict:
        if self._status == "online":
            detail = (
                self._fallback_note
                if self._fallback_note
                else f"{self._active_model} (dim={self._dimension}, {self._active_provider})"
            )
            return {
                "provider": self._active_provider,
                "model": self._active_model,
                "dimension": self._dimension,
                "status": "online",
                "detail": detail,
            }
        return {
            "provider": provider or self._active_provider,
            "model": self._active_model,
            "dimension": self._dimension,
            "status": "offline",
            "detail": f"Unavailable: {self._error or 'Not loaded'}",
        }


embedding_service = EmbeddingService()
