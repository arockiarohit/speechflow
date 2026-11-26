"""Pydantic schemas for transcription endpoints."""

from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field


class TranscriptionCreate(BaseModel):
    """Schema for creating a new transcription."""
    transcription_text: str = Field(..., min_length=1, description="The transcribed text")
    language: Optional[str] = Field(None, max_length=50, description="Detected language")
    duration_seconds: Optional[float] = Field(None, ge=0, description="Recording duration in seconds")


class TranscriptionUpdate(BaseModel):
    """Schema for updating an existing transcription."""
    transcription_text: Optional[str] = Field(None, min_length=1, description="Updated text")
    language: Optional[str] = Field(None, max_length=50, description="Updated language")
    duration_seconds: Optional[float] = Field(None, ge=0, description="Updated duration")


class TranscriptionResponse(BaseModel):
    """Schema for a single transcription response."""
    id: int
    transcription_text: str
    language: Optional[str] = None
    duration_seconds: Optional[float] = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class TranscriptionListResponse(BaseModel):
    """Schema for paginated transcription list."""
    items: list[TranscriptionResponse]
    total: int
    page: int
    page_size: int
    total_pages: int


class LanguageStat(BaseModel):
    """Language usage statistic."""
    language: str
    count: int


class DashboardStats(BaseModel):
    """Schema for dashboard statistics."""
    total_transcriptions: int
    today_transcriptions: int
    total_duration_seconds: float
    top_languages: list[LanguageStat]
    recent_transcriptions: list[TranscriptionResponse]
