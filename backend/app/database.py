"""Database engine, URL normalization, and async session management."""

from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.config import get_settings

_DEFAULT_SYNC_URL = "postgresql://postgres:postgres@localhost:5432/speechflow"


def normalize_async_db_url(url: str) -> str:
    """Convert standard postgres:// or postgresql:// URLs to asyncpg-compatible URLs."""
    if not url or url.startswith("sqlite"):
        return url

    normalized = url.strip()
    if normalized.startswith("postgres://"):
        normalized = "postgresql+asyncpg://" + normalized[len("postgres://"):]
    elif normalized.startswith("postgresql://"):
        normalized = "postgresql+asyncpg://" + normalized[len("postgresql://"):]

    parts = urlsplit(normalized)
    if parts.query:
        filtered = []
        has_ssl = False
        for key, val in parse_qsl(parts.query, keep_blank_values=True):
            lower_k = key.lower()
            if lower_k == "sslmode":
                if val.lower() in ("require", "verify-ca", "verify-full"):
                    has_ssl = True
            elif lower_k == "channel_binding":
                continue
            else:
                if lower_k == "ssl":
                    has_ssl = True
                filtered.append((key, val))
        if has_ssl and not any(k.lower() == "ssl" for k, _ in filtered):
            filtered.append(("ssl", "require"))
        normalized = urlunsplit(parts._replace(query=urlencode(filtered)))
    return normalized


def get_sync_database_url(async_url: str, sync_url: str) -> str:
    """Resolve a psycopg2/Alembic sync URL, falling back to async_url if sync_url is default."""
    candidate = sync_url.strip() if sync_url else ""
    if (not candidate or candidate == _DEFAULT_SYNC_URL) and async_url and async_url != "postgresql+asyncpg://postgres:postgres@localhost:5432/speechflow":
        candidate = async_url.strip()

    if not candidate or candidate.startswith("sqlite"):
        return candidate

    if candidate.startswith("postgresql+asyncpg://"):
        candidate = "postgresql://" + candidate[len("postgresql+asyncpg://"):]
    elif candidate.startswith("postgres://"):
        candidate = "postgresql://" + candidate[len("postgres://"):]

    parts = urlsplit(candidate)
    if parts.query:
        filtered = []
        has_sslmode = False
        for key, val in parse_qsl(parts.query, keep_blank_values=True):
            if key.lower() == "ssl":
                has_sslmode = True
                filtered.append(("sslmode", "require" if val.lower() in ("true", "1", "require") else val))
            else:
                if key.lower() == "sslmode":
                    has_sslmode = True
                filtered.append((key, val))
        if has_sslmode:
            candidate = urlunsplit(parts._replace(query=urlencode(filtered)))
    return candidate


settings = get_settings()

engine = create_async_engine(
    normalize_async_db_url(settings.DATABASE_URL),
    echo=False,
    pool_size=10,
    max_overflow=20,
    pool_pre_ping=True,
)

async_session_maker = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


class Base(DeclarativeBase):
    pass


async def get_db():
    """Dependency that yields a database session."""
    async with async_session_maker() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()


async def check_db_connection() -> bool:
    """Check if the database is reachable."""
    try:
        async with async_session_maker() as session:
            await session.execute(text("SELECT 1"))
        return True
    except Exception:
        return False
