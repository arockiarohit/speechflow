"""REST API router for transcription CRUD operations."""

from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.schemas.transcription import (
    TranscriptionCreate,
    TranscriptionUpdate,
    TranscriptionResponse,
    TranscriptionListResponse,
)
from app.services.transcription_service import TranscriptionService

router = APIRouter(prefix="/api/transcriptions", tags=["Transcriptions"])


@router.post("", response_model=TranscriptionResponse, status_code=201)
async def create_transcription(
    data: TranscriptionCreate,
    db: AsyncSession = Depends(get_db),
):
    """Create and save a new transcription."""
    transcription = await TranscriptionService.create(db, data)
    return TranscriptionResponse.model_validate(transcription)


@router.get("", response_model=TranscriptionListResponse)
async def list_transcriptions(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    search: Optional[str] = Query(None),
    language: Optional[str] = Query(None),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    sort_order: str = Query("newest", pattern="^(newest|oldest)$"),
    db: AsyncSession = Depends(get_db),
):
    """Retrieve paginated transcription history with filters."""
    return await TranscriptionService.get_list(
        db,
        page=page,
        page_size=page_size,
        search=search,
        language=language,
        date_from=date_from,
        date_to=date_to,
        sort_order=sort_order,
    )


@router.get("/{transcription_id}", response_model=TranscriptionResponse)
async def get_transcription(
    transcription_id: int,
    db: AsyncSession = Depends(get_db),
):
    """Retrieve a specific transcription by ID."""
    transcription = await TranscriptionService.get_by_id(db, transcription_id)
    if not transcription:
        raise HTTPException(status_code=404, detail="Transcription not found")
    return TranscriptionResponse.model_validate(transcription)


@router.put("/{transcription_id}", response_model=TranscriptionResponse)
async def update_transcription(
    transcription_id: int,
    data: TranscriptionUpdate,
    db: AsyncSession = Depends(get_db),
):
    """Update an existing transcription."""
    transcription = await TranscriptionService.update(db, transcription_id, data)
    if not transcription:
        raise HTTPException(status_code=404, detail="Transcription not found")
    return TranscriptionResponse.model_validate(transcription)


@router.delete("/{transcription_id}", status_code=204)
async def delete_transcription(
    transcription_id: int,
    db: AsyncSession = Depends(get_db),
):
    """Delete a transcription."""
    deleted = await TranscriptionService.delete(db, transcription_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Transcription not found")
