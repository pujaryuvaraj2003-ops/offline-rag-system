from pathlib import Path
from typing import Optional, Set, Tuple
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]

PDF_EXTENSIONS: Set[str] = {".pdf"}
DOCUMENT_EXTENSIONS: Set[str] = {".docx", ".txt", ".md", ".markdown", ".html", ".htm", ".csv"}
IMAGE_EXTENSIONS: Set[str] = {".jpg", ".jpeg", ".png", ".webp"}
AUDIO_EXTENSIONS: Set[str] = {".mp3", ".wav", ".m4a", ".ogg", ".flac", ".aac"}
VIDEO_EXTENSIONS: Set[str] = {".mp4", ".mkv", ".mov", ".avi", ".webm"}

SUPPORTED_EXTENSIONS: Set[str] = (
    PDF_EXTENSIONS
    | DOCUMENT_EXTENSIONS
    | IMAGE_EXTENSIONS
    | AUDIO_EXTENSIONS
    | VIDEO_EXTENSIONS
)

VALID_MODALITIES: Tuple[str, ...] = ("audio", "image", "pdf", "document", "video", "voice")

MIME_EXTENSION_MAP = {
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".md": "text/markdown",
    ".markdown": "text/markdown",
    ".html": "text/html",
    ".htm": "text/html",
    ".csv": "text/csv",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
    ".ogg": "audio/ogg",
    ".flac": "audio/flac",
    ".aac": "audio/aac",
    ".mp4": "video/mp4",
    ".mkv": "video/x-matroska",
    ".mov": "video/quicktime",
    ".avi": "video/x-msvideo",
    ".webm": "video/webm",
}


def infer_modality(file_type: str, requested_modality: Optional[str] = None) -> str:
    ext = "." + file_type.lower().lstrip(".")
    req = (requested_modality or "").strip().lower()
    if req == "voice" and (ext in AUDIO_EXTENSIONS or ext == ".webm"):
        return "voice"
    if req in VALID_MODALITIES:
        if req == "pdf" and ext in PDF_EXTENSIONS:
            return "pdf"
        if req == "image" and ext in IMAGE_EXTENSIONS:
            return "image"
        if req == "audio" and ext in AUDIO_EXTENSIONS:
            return "audio"
        if req == "video" and ext in VIDEO_EXTENSIONS:
            return "video"
        if req == "document" and ext in DOCUMENT_EXTENSIONS:
            return "document"

    if ext in PDF_EXTENSIONS:
        return "pdf"
    if ext in IMAGE_EXTENSIONS:
        return "image"
    if ext in AUDIO_EXTENSIONS:
        return "audio"
    if ext in VIDEO_EXTENSIONS:
        return "video"
    return "document"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "LocalMind"
    APP_VERSION: str = "1.1.0"
    HOST: str = "127.0.0.1"
    PORT: int = 8001

    UPLOAD_DIR: str = "uploads"
    DATA_DIR: str = "data"
    VECTOR_STORE_DIR: str = "vector_store"
    LOG_DIR: str = "logs"

    OLLAMA_BASE_URL: str = "http://127.0.0.1:11434"
    DEFAULT_LLM_MODEL: str = "llama3.2:latest"
    DEFAULT_VISION_MODEL: str = "moondream:latest"
    ENABLE_VISION_CAPTIONING: bool = True
    VISION_OCR_SKIP_CHARS: int = 40
    VISION_TIMEOUT_SECONDS: float = 20.0
    VIDEO_MAX_KEYFRAMES: int = 3
    VIDEO_FRAME_MAX_WIDTH: int = 512
    VIDEO_OCR_CONCURRENCY: int = 2
    AUDIO_TRANSCRIPTION_TIMEOUT_SECONDS: float = 120.0
    WHISPER_MODEL: str = "base"
    WHISPER_VAD_FILTER: bool = False
    DEFAULT_TARGET_LANGUAGE: str = "auto"
    TARGET_LANGUAGE: Optional[str] = None
    TRANSLATION_PROVIDER: str = "api"  # api | local
    TRANSLATOR_API_URL: str = "https://translate.googleapis.com/translate_a/single"
    GOOGLE_TRANSLATE_API_KEY: str = ""
    TRANSLATOR_API_KEY: str = ""
    TRANSLATOR_API_TIMEOUT_SECONDS: float = 10.0
    LLM_TEMPERATURE: float = 0.2
    LLM_MAX_TOKENS: int = 1024
    LLM_TIMEOUT_SECONDS: int = 120

    EMBEDDING_PROVIDER: str = "sentence_transformers"
    EMBEDDING_MODEL: str = "all-MiniLM-L6-v2"
    OLLAMA_EMBEDDING_MODEL: str = "nomic-embed-text:latest"
    EMBEDDING_BATCH_SIZE: int = 32

    CHUNK_SIZE: int = 700
    CHUNK_OVERLAP: int = 120
    TOP_K: int = 3
    RAG_CONTEXT_CHUNK_CHARS: int = 500
    RAG_MAX_PREDICT_TOKENS: int = 350
    SIMILARITY_THRESHOLD: float = 0.25
    MAX_UPLOAD_SIZE_MB: int = 50
    MAX_CONCURRENT_JOBS: int = 2

    @property
    def upload_path(self) -> Path:
        p = Path(self.UPLOAD_DIR)
        return p if p.is_absolute() else BACKEND_DIR / p

    @property
    def data_path(self) -> Path:
        p = Path(self.DATA_DIR)
        return p if p.is_absolute() else BACKEND_DIR / p

    @property
    def vector_store_path(self) -> Path:
        p = Path(self.VECTOR_STORE_DIR)
        return p if p.is_absolute() else BACKEND_DIR / p

    @property
    def log_path(self) -> Path:
        p = Path(self.LOG_DIR)
        return p if p.is_absolute() else BACKEND_DIR / p

    @property
    def effective_target_language(self) -> str:
        return (self.TARGET_LANGUAGE or self.DEFAULT_TARGET_LANGUAGE or "auto").strip().lower()

    @property
    def effective_translator_api_key(self) -> str:
        return (self.GOOGLE_TRANSLATE_API_KEY or self.TRANSLATOR_API_KEY or "").strip()

    @property
    def db_path(self) -> Path:
        return self.data_path / "localmind.db"

    def ensure_directories(self) -> None:
        self.upload_path.mkdir(parents=True, exist_ok=True)
        self.data_path.mkdir(parents=True, exist_ok=True)
        self.vector_store_path.mkdir(parents=True, exist_ok=True)
        self.log_path.mkdir(parents=True, exist_ok=True)


settings = Settings()
