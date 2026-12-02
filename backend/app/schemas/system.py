from typing import List, Optional, Dict, Any
from pydantic import BaseModel


class ServiceCheck(BaseModel):
    name: str
    status: str  # "online" | "offline" | "degraded" | "unavailable"
    detail: str


class SystemHealthResponse(BaseModel):
    status: str  # "healthy" | "degraded"
    app_name: str
    version: str
    offline_mode: bool = True
    backend: ServiceCheck
    ollama: ServiceCheck
    llm: ServiceCheck
    vision: ServiceCheck
    ocr: ServiceCheck
    speech: Optional[ServiceCheck] = None
    embeddings: ServiceCheck
    vector_db: ServiceCheck
    stats: Dict[str, Any]


class OllamaModelInfo(BaseModel):
    name: str
    size: Optional[int] = None
    size_human: str = ""
    modified_at: Optional[str] = None
    family: Optional[str] = None
    parameter_size: Optional[str] = None
    is_vision: bool = False
    is_embedding: bool = False


class ModelsListResponse(BaseModel):
    ollama_available: bool
    selected_llm: str
    selected_vision_model: str
    selected_llm_installed: bool
    selected_vision_installed: bool
    models: List[OllamaModelInfo]
    error: Optional[str] = None
