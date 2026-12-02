from typing import List, Optional, Dict, Any
from pydantic import BaseModel


class ProcessingLogOut(BaseModel):
    id: int
    document_id: str
    stage: str
    level: str
    message: str
    created_at: str


class DocumentOut(BaseModel):
    id: str
    filename: str
    file_type: str
    modality: str = "document"  # audio | image | pdf | document | video | voice
    file_size: int
    file_hash: str
    status: str  # Uploaded | Processing | Extracting | Embedding | Indexing | Ready | Failed
    status_detail: Optional[str] = None
    error_message: Optional[str] = None
    chunk_count: int = 0
    page_count: Optional[int] = None
    has_ocr: bool = False
    has_vision: bool = False
    metadata: Dict[str, Any] = {}
    created_at: str
    updated_at: str


class DocumentDetailOut(DocumentOut):
    logs: List[ProcessingLogOut] = []
    sample_chunks: List[Dict[str, Any]] = []
    extracted_text: str = ""


class DocumentListResponse(BaseModel):
    documents: List[DocumentOut]
    total: int
    ready_count: int
    total_chunks: int
    modality_counts: Dict[str, int] = {}


class UploadFileResult(BaseModel):
    filename: str
    document_id: Optional[str] = None
    modality: str = "document"
    status: str  # "queued" | "duplicate" | "rejected"
    message: str


class UploadResponse(BaseModel):
    results: List[UploadFileResult]
    queued_count: int
    duplicate_count: int
    rejected_count: int
