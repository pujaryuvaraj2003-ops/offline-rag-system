import base64
import json
from typing import Any, AsyncGenerator, Dict, List, Optional
import httpx

from app.core.config import settings
from app.core.logging import logger

VISION_KEYWORDS = ("vl", "llava", "bakllava", "moondream", "minicpm-v", "vision", "pixtral", "granite-vision")
EMBED_KEYWORDS = ("embed", "bge", "minilm", "nomic-embed", "mxbai-embed", "snowflake-arctic-embed")


def format_bytes(size: Optional[int]) -> str:
    if not size:
        return "Unknown"
    val = float(size)
    for unit in ("B", "KB", "MB", "GB"):
        if val < 1024.0:
            return f"{val:.1f} {unit}"
        val /= 1024.0
    return f"{val:.1f} TB"


def is_vision_model_name(name: str) -> bool:
    low = name.lower()
    return any(k in low for k in VISION_KEYWORDS)


def is_embedding_model_name(name: str) -> bool:
    low = name.lower()
    return any(k in low for k in EMBED_KEYWORDS)


class OllamaClient:
    def __init__(self) -> None:
        self.base_url = settings.OLLAMA_BASE_URL.rstrip("/")

    async def list_models(self) -> Dict[str, Any]:
        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                resp = await client.get(f"{self.base_url}/api/tags")
                resp.raise_for_status()
                payload = resp.json()
                raw_models = payload.get("models", [])
                models = []
                for m in raw_models:
                    name = m.get("name", "")
                    details = m.get("details") or {}
                    models.append(
                        {
                            "name": name,
                            "size": m.get("size"),
                            "size_human": format_bytes(m.get("size")),
                            "modified_at": m.get("modified_at"),
                            "family": details.get("family"),
                            "parameter_size": details.get("parameter_size"),
                            "is_vision": is_vision_model_name(name),
                            "is_embedding": is_embedding_model_name(name),
                        }
                    )
                return {"available": True, "models": models, "error": None}
        except httpx.ConnectError:
            return {
                "available": False,
                "models": [],
                "error": f"Ollama is not reachable at {self.base_url}. Ensure Ollama is running.",
            }
        except Exception as exc:
            logger.warning("Failed to list Ollama models: %s", exc)
            return {"available": False, "models": [], "error": str(exc)}

    async def is_model_installed(self, model_name: str) -> bool:
        if not model_name:
            return False
        info = await self.list_models()
        if not info["available"]:
            return False
        names = {m["name"] for m in info["models"]}
        if model_name in names:
            return True
        # Match tagless name against :latest
        if ":" not in model_name and f"{model_name}:latest" in names:
            return True
        return False

    async def generate_chat_stream(
        self,
        model: str,
        messages: List[Dict[str, str]],
        temperature: float = 0.2,
        max_tokens: int = 350,
    ) -> AsyncGenerator[str, None]:
        payload = {
            "model": model,
            "messages": messages,
            "stream": True,
            "keep_alive": "10m",
            "options": {
                "temperature": temperature,
                "num_predict": max_tokens,
                "num_ctx": 2048,
            },
        }
        timeout = httpx.Timeout(settings.LLM_TIMEOUT_SECONDS, connect=8.0)
        async with httpx.AsyncClient(timeout=timeout) as client:
            async with client.stream("POST", f"{self.base_url}/api/chat", json=payload) as resp:
                if resp.status_code != 200:
                    body = await resp.aread()
                    raise RuntimeError(
                        f"Ollama error ({resp.status_code}): {body.decode('utf-8', errors='ignore')}"
                    )
                async for line in resp.aiter_lines():
                    if not line:
                        continue
                    try:
                        chunk = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    if chunk.get("error"):
                        raise RuntimeError(chunk["error"])
                    msg = chunk.get("message") or {}
                    content = msg.get("content", "")
                    if content:
                        yield content
                    if chunk.get("done"):
                        break

    async def generate_chat(
        self,
        model: str,
        messages: List[Dict[str, str]],
        temperature: float = 0.2,
        max_tokens: int = 1024,
    ) -> str:
        parts: List[str] = []
        async for delta in self.generate_chat_stream(
            model=model,
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
        ):
            parts.append(delta)
        return "".join(parts)

    async def analyze_image(
        self,
        model: str,
        image_bytes: bytes,
        prompt: str,
        timeout_seconds: float = 20.0,
    ) -> str:
        b64 = base64.b64encode(image_bytes).decode("ascii")
        payload = {
            "model": model,
            "messages": [
                {
                    "role": "user",
                    "content": prompt,
                    "images": [b64],
                }
            ],
            "stream": False,
            "keep_alive": "10m",
            "options": {
                "temperature": 0.1,
                "num_predict": 160,
                "num_ctx": 1024,
            },
        }
        timeout = httpx.Timeout(timeout_seconds, connect=5.0)
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(f"{self.base_url}/api/chat", json=payload)
            if resp.status_code != 200:
                raise RuntimeError(f"Vision model error ({resp.status_code}): {resp.text}")
            data = resp.json()
            return (data.get("message") or {}).get("content", "").strip()


ollama_client = OllamaClient()
