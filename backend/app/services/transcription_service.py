"""CRUD service for transcriptions."""

import logging
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import select, func, desc, asc
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.transcription import Transcription
from app.schemas.transcription import (
    TranscriptionCreate,
    TranscriptionUpdate,
    TranscriptionResponse,
    TranscriptionListResponse,
    DashboardStats,
    LanguageStat,
)

logger = logging.getLogger(__name__)


def _parse_iso_datetime(date_str: str, end_of_day: bool = False) -> Optional[datetime]:
    """Parse an ISO date or datetime string into a timezone-aware UTC datetime."""
    try:
        dt = datetime.fromisoformat(date_str)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        if end_of_day and len(date_str) <= 10:
            dt = dt.replace(hour=23, minute=59, second=59, microsecond=999999)
        return dt
    except ValueError:
        return None


class TranscriptionService:
    """Service layer for transcription CRUD operations."""

    @staticmethod
    async def create(db: AsyncSession, data: TranscriptionCreate) -> Transcription:
        """Create a new transcription record."""
        transcription = Transcription(
            transcription_text=data.transcription_text,
            language=data.language,
            duration_seconds=data.duration_seconds,
        )
        db.add(transcription)
        await db.flush()
        await db.refresh(transcription)
        logger.info(f"Created transcription id={transcription.id}")
        return transcription

    @staticmethod
    async def get_by_id(db: AsyncSession, transcription_id: int) -> Optional[Transcription]:
        """Retrieve a single transcription by ID."""
        result = await db.execute(
            select(Transcription).where(Transcription.id == transcription_id)
        )
        return result.scalar_one_or_none()

    @staticmethod
    async def get_list(
        db: AsyncSession,
        page: int = 1,
        page_size: int = 20,
        search: Optional[str] = None,
        language: Optional[str] = None,
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
        sort_order: str = "newest",
    ) -> TranscriptionListResponse:
        """Retrieve paginated, filterable transcription list."""
        query = select(Transcription)
        count_query = select(func.count(Transcription.id))

        if search:
            search_filter = Transcription.transcription_text.ilike(f"%{search}%")
            query = query.where(search_filter)
            count_query = count_query.where(search_filter)

        if language:
            lang_filter = Transcription.language == language
            query = query.where(lang_filter)
            count_query = count_query.where(lang_filter)

        if date_from:
            dt_from = _parse_iso_datetime(date_from, end_of_day=False)
            if dt_from is not None:
                query = query.where(Transcription.created_at >= dt_from)
                count_query = count_query.where(Transcription.created_at >= dt_from)

        if date_to:
            dt_to = _parse_iso_datetime(date_to, end_of_day=True)
            if dt_to is not None:
                query = query.where(Transcription.created_at <= dt_to)
                count_query = count_query.where(Transcription.created_at <= dt_to)

        if sort_order == "oldest":
            query = query.order_by(asc(Transcription.created_at), asc(Transcription.id))
        else:
            query = query.order_by(desc(Transcription.created_at), desc(Transcription.id))

        total_result = await db.execute(count_query)
        total = total_result.scalar() or 0

        total_pages = max(1, (total + page_size - 1) // page_size)
        offset = (page - 1) * page_size
        query = query.offset(offset).limit(page_size)

        result = await db.execute(query)
        items = result.scalars().all()

        return TranscriptionListResponse(
            items=[TranscriptionResponse.model_validate(t) for t in items],
            total=total,
            page=page,
            page_size=page_size,
            total_pages=total_pages,
        )

    @staticmethod
    async def update(
        db: AsyncSession, transcription_id: int, data: TranscriptionUpdate
    ) -> Optional[Transcription]:
        """Update an existing transcription."""
        transcription = await TranscriptionService.get_by_id(db, transcription_id)
        if not transcription:
            return None

        update_data = data.model_dump(exclude_unset=True)
        for field, value in update_data.items():
            setattr(transcription, field, value)

        transcription.updated_at = datetime.now(timezone.utc)
        await db.flush()
        await db.refresh(transcription)
        logger.info(f"Updated transcription id={transcription_id}")
        return transcription

    @staticmethod
    async def delete(db: AsyncSession, transcription_id: int) -> bool:
        """Delete a transcription by ID."""
        transcription = await TranscriptionService.get_by_id(db, transcription_id)
        if not transcription:
            return False
        await db.delete(transcription)
        await db.flush()
        logger.info(f"Deleted transcription id={transcription_id}")
        return True

    @staticmethod
    async def get_dashboard_stats(db: AsyncSession) -> DashboardStats:
        """Calculate dashboard statistics from the database."""
        total_result = await db.execute(select(func.count(Transcription.id)))
        total_transcriptions = total_result.scalar() or 0

        today_start = datetime.now(timezone.utc).replace(
            hour=0, minute=0, second=0, microsecond=0
        )
        today_result = await db.execute(
            select(func.count(Transcription.id)).where(
                Transcription.created_at >= today_start
            )
        )
        today_transcriptions = today_result.scalar() or 0

        duration_result = await db.execute(
            select(func.coalesce(func.sum(Transcription.duration_seconds), 0.0))
        )
        total_duration = float(duration_result.scalar() or 0.0)

        lang_result = await db.execute(
            select(Transcription.language, func.count(Transcription.id).label("cnt"))
            .where(Transcription.language.isnot(None))
            .group_by(Transcription.language)
            .order_by(desc("cnt"))
            .limit(5)
        )
        top_languages = [
            LanguageStat(language=row[0] or "Unknown", count=row[1])
            for row in lang_result.all()
        ]

        recent_result = await db.execute(
            select(Transcription)
            .order_by(desc(Transcription.created_at), desc(Transcription.id))
            .limit(5)
        )
        recent = [
            TranscriptionResponse.model_validate(t) for t in recent_result.scalars().all()
        ]

        return DashboardStats(
            total_transcriptions=total_transcriptions,
            today_transcriptions=today_transcriptions,
            total_duration_seconds=total_duration,
            top_languages=top_languages,
            recent_transcriptions=recent,
        )
