from typing import List, Optional, Dict, Any
from pydantic import BaseModel, Field


class SourceCitation(BaseModel):
    document_id: str
    filename: str
    file_type: str
    modality: Optional[str] = None
    page_number: Optional[int] = None
    section_heading: Optional[str] = None
    chunk_index: int
    score: float
    excerpt: str
    metadata: Dict[str, Any] = {}


class ChatMessageOut(BaseModel):
    id: str
    session_id: str
    role: str  # "user" | "assistant"
    content: str
    sources: List[SourceCitation] = []
    model_used: Optional[str] = None
    target_language: Optional[str] = None
    error: Optional[str] = None
    created_at: str


class ChatSessionOut(BaseModel):
    id: str
    title: str
    model_used: Optional[str] = None
    target_language: Optional[str] = None
    modality_filter: Optional[str] = None
    message_count: int = 0
    created_at: str
    updated_at: str


class ChatSessionDetailOut(ChatSessionOut):
    messages: List[ChatMessageOut] = []


class ChatRequest(BaseModel):
    session_id: Optional[str] = None
    message: str = Field(..., min_length=1, max_length=12000)
    model: Optional[str] = None
    top_k: Optional[int] = Field(default=None, ge=1, le=20)
    temperature: Optional[float] = Field(default=None, ge=0.0, le=2.0)
    max_tokens: Optional[int] = Field(default=None, ge=64, le=8192)
    similarity_threshold: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    document_ids: Optional[List[str]] = None
    modality: Optional[str] = None
    target_language: Optional[str] = None


class RenameSessionRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=120)
