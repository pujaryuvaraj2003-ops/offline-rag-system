from typing import Dict, List, Optional
from pydantic import BaseModel, Field


class LanguageInfo(BaseModel):
    code: str
    name: str
    native: str


class AppSettingsOut(BaseModel):
    llm_model: str
    vision_model: str
    enable_vision_captioning: bool = True
    vision_ocr_skip_chars: int = 40
    video_max_keyframes: int = 3
    video_frame_max_width: int = 512
    target_language: str = "auto"
    translation_provider: str = "api"
    translator_api_url: str = "https://translate.googleapis.com/translate_a/single"
    translator_api_configured: bool = False
    temperature: float
    max_tokens: int
    embedding_provider: str
    embedding_model: str
    embedding_dimension: Optional[int] = None
    embedding_status: str
    chunk_size: int
    chunk_overlap: int
    top_k: int
    similarity_threshold: float
    max_upload_size_mb: int
    batch_embedding_size: int
    supported_formats: List[str]
    supported_languages: List[LanguageInfo] = []
    ocr_available: bool
    ocr_detail: str
    vision_available: bool
    vision_detail: str
    speech_available: bool = False
    speech_detail: str = ""
    vector_store_path: str
    vector_store_status: str
    indexed_document_count: int
    total_chunk_count: int
    modality_stats: Dict[str, Dict[str, int]] = {}
    app_version: str


class AppSettingsUpdate(BaseModel):
    llm_model: Optional[str] = None
    vision_model: Optional[str] = None
    enable_vision_captioning: Optional[bool] = None
    vision_ocr_skip_chars: Optional[int] = Field(default=None, ge=0, le=500)
    video_max_keyframes: Optional[int] = Field(default=None, ge=1, le=5)
    video_frame_max_width: Optional[int] = Field(default=None, ge=256, le=1024)
    target_language: Optional[str] = None
    translation_provider: Optional[str] = Field(default=None, pattern="^(local|api)$")
    translator_api_url: Optional[str] = Field(default=None, max_length=500)
    translator_api_key: Optional[str] = Field(default=None, max_length=500)
    temperature: Optional[float] = Field(default=None, ge=0.0, le=2.0)
    max_tokens: Optional[int] = Field(default=None, ge=64, le=8192)
    embedding_provider: Optional[str] = None
    chunk_size: Optional[int] = Field(default=None, ge=150, le=4000)
    chunk_overlap: Optional[int] = Field(default=None, ge=0, le=1000)
    top_k: Optional[int] = Field(default=None, ge=1, le=20)
    similarity_threshold: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    max_upload_size_mb: Optional[int] = Field(default=None, ge=1, le=500)
    batch_embedding_size: Optional[int] = Field(default=None, ge=1, le=128)
