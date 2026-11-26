"""Dashboard and health check router."""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db, check_db_connection
from app.schemas.transcription import DashboardStats
from app.services.transcription_service import TranscriptionService
from app.services.whisper_service import get_model_info
from app.config import get_settings

router = APIRouter(tags=["Dashboard"])


@router.get("/api/dashboard/stats", response_model=DashboardStats)
async def get_dashboard_stats(db: AsyncSession = Depends(get_db)):
    """Return dashboard statistics from the database."""
    return await TranscriptionService.get_dashboard_stats(db)


@router.get("/health")
async def health_check():
    """Return application health information."""
    settings = get_settings()
    db_ok = await check_db_connection()
    model_info = get_model_info()

    return {
        "status": "healthy" if db_ok else "degraded",
        "database": "connected" if db_ok else "disconnected",
        "model": model_info,
        "settings": {
            "model_size": settings.MODEL_SIZE,
            "device": settings.DEVICE,
            "compute_type": settings.COMPUTE_TYPE,
            "language": settings.LANGUAGE,
            "chunk_duration_s": settings.CHUNK_DURATION_S,
            "overlap_duration_s": settings.OVERLAP_DURATION_S,
        },
    }
