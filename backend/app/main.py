"""FastAPI application entry point."""

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.database import engine, Base
from app.routers.transcriptions import router as transcriptions_router
from app.routers.dashboard import router as dashboard_router
from app.websocket.handler import websocket_transcribe
from app.services.whisper_service import load_model
from app.services.gemini_service import close_gemini_client, is_gemini_active
from app.utils.logging_config import setup_logging

setup_logging()
logger = logging.getLogger(__name__)

settings = get_settings()


async def _preload_model() -> None:
    """Pre-load Faster-Whisper in background when needed as primary or fallback engine."""
    try:
        if settings.TRANSCRIPTION_PROVIDER.strip().lower() == "gemini" and is_gemini_active():
            return
        await load_model()
    except asyncio.CancelledError:
        pass
    except Exception as exc:
        logger.warning("Model pre-loading failed (will retry on first request): %s", exc)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application startup and shutdown."""
    logger.info("Starting SpeechFlow application...")

    try:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        logger.info("Database tables ensured")
    except Exception as exc:
        logger.warning("Database initialization deferred (DB unreachable at startup): %s", exc)

    preload_task = asyncio.create_task(_preload_model())

    yield

    if not preload_task.done():
        preload_task.cancel()
        try:
            await preload_task
        except asyncio.CancelledError:
            pass

    await close_gemini_client()
    await engine.dispose()
    logger.info("SpeechFlow application shut down")


app = FastAPI(
    title="SpeechFlow API",
    description="Real-Time Speech-to-Text API with Faster-Whisper",
    version="1.0.0",
    lifespan=lifespan,
)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins_list,
    allow_origin_regex=settings.ALLOWED_ORIGIN_REGEX or None,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# REST routers
app.include_router(transcriptions_router)
app.include_router(dashboard_router)


# WebSocket endpoint
@app.websocket("/ws/transcribe")
async def ws_transcribe(websocket: WebSocket):
    await websocket_transcribe(websocket)


@app.get("/")
async def root():
    return {
        "app": "SpeechFlow",
        "version": "1.0.0",
        "docs": "/docs",
        "health": "/health",
    }
