"""SQLAlchemy model for transcriptions."""

from sqlalchemy import (
    Column,
    Integer,
    Text,
    String,
    Numeric,
    DateTime,
    Index,
    func,
)
from app.database import Base


class Transcription(Base):
    """ORM model representing a saved speech-to-text transcription."""

    __tablename__ = "transcriptions"

    id = Column(Integer, primary_key=True, autoincrement=True)
    transcription_text = Column(Text, nullable=False)
    language = Column(String(50), nullable=True)
    duration_seconds = Column(Numeric(10, 2, asdecimal=False), nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    __table_args__ = (
        Index("ix_transcriptions_created_at", "created_at"),
        Index("ix_transcriptions_language", "language"),
    )

    def __repr__(self) -> str:
        return f"<Transcription(id={self.id}, language={self.language})>"
