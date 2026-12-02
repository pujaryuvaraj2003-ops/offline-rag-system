from typing import Optional
from pydantic import BaseModel, Field


class TranslateRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=24000)
    target_language: str = Field(..., min_length=1, max_length=32)
    source_language: Optional[str] = "auto"
    model: Optional[str] = None
    preserve_citations: bool = True


class TranslateResponse(BaseModel):
    translated_text: str
    target_language: str
    target_language_label: str
    model_used: str
    cached: bool = False
    provider_used: str = "api"  # api | local | cache | skipped


class DocumentTranslateRequest(BaseModel):
    target_language: str = Field(..., min_length=1, max_length=32)
    summarize: bool = False
    model: Optional[str] = None
