"""WebSocket handler for real-time audio transcription."""

import asyncio
import base64
import binascii
import json
import logging
import time
from typing import Optional

from fastapi import WebSocket, WebSocketDisconnect

from app.config import get_settings
from app.services import gemini_service
from app.services.whisper_service import (
    audio_bytes_to_numpy,
    detect_mixed_language,
    load_model,
    transcribe_audio,
)
from app.utils.audio import AudioBuffer

logger = logging.getLogger(__name__)
settings = get_settings()

_EXPLICIT_LANGUAGES = frozenset({"en", "hi", "ta", "mixed", "ta-en"})


class TranscriptionSession:
    """Manages a single WebSocket transcription session without blocking the receive loop."""

    def __init__(self, websocket: WebSocket):
        self.websocket = websocket
        self.buffer = AudioBuffer(
            sample_rate=settings.SAMPLE_RATE,
            chunk_duration=settings.CHUNK_DURATION_S,
            overlap_duration=settings.OVERLAP_DURATION_S,
            partial_interval=settings.PARTIAL_INTERVAL_S,
        )
        self.is_recording = False
        self.is_paused = False
        self.start_time: Optional[float] = None
        self.pause_start: Optional[float] = None
        self.total_paused_duration: float = 0.0
        self.requested_language: str = settings.LANGUAGE
        self.detected_language: Optional[str] = None
        self._process_lock = asyncio.Lock()
        self._worker_task: Optional[asyncio.Task] = None

    async def send_message(self, msg_type: str, data: dict) -> None:
        """Send a JSON message to the client."""
        try:
            await self.websocket.send_json({"type": msg_type, **data})
        except Exception as exc:
            logger.warning("Failed to send WS message: %s", exc)

    def _update_detected_language(self, chunk_lang: Optional[str]) -> None:
        """Track detected language cleanly without letting a single noisy chunk force mixed."""
        if not chunk_lang:
            return
        if self.requested_language in _EXPLICIT_LANGUAGES:
            self.detected_language = self.requested_language
            return
        if chunk_lang == "mixed":
            self.detected_language = "mixed"
            return

        full_text = self.buffer.get_finalized_transcript()
        self.detected_language = detect_mixed_language(full_text, chunk_lang)

    async def _cancel_worker(self) -> None:
        """Cancel any active background worker task cleanly."""
        if self._worker_task is not None and not self._worker_task.done():
            self._worker_task.cancel()
            try:
                await self._worker_task
            except (asyncio.CancelledError, Exception):
                pass
        self._worker_task = None

    async def _wait_for_worker(self) -> None:
        """Wait for any background transcription task to finish."""
        if self._worker_task is not None and not self._worker_task.done():
            try:
                await self._worker_task
            except Exception as exc:
                logger.warning("Worker task error during flush: %s", exc)
        self._worker_task = None

    async def _finalize_chunk(self, audio_chunk) -> Optional[str]:
        """Transcribe an audio chunk, update session state, and return newly appended text."""
        result = await transcribe_audio(audio_chunk, self.requested_language, is_partial=False)
        if not result.get("text"):
            return None
        new_text = self.buffer.finalize_text(result["text"])
        self._update_detected_language(result.get("language"))
        return new_text

    async def handle_start(self, language: Optional[str] = None) -> None:
        """Start a new recording session."""
        await self._wait_for_worker()
        self.buffer.reset()
        self.is_recording = True
        self.is_paused = False
        self.start_time = time.time()
        self.pause_start = None
        self.total_paused_duration = 0.0
        self.detected_language = None
        self.requested_language = language or settings.LANGUAGE

        try:
            if gemini_service.is_gemini_active():
                asyncio.create_task(gemini_service.warmup_gemini_client())
            else:
                await load_model()
            await self.send_message("status", {"status": "recording", "message": "Recording started"})
        except Exception as exc:
            self.is_recording = False
            await self.send_message("error", {"message": f"Model loading failed: {str(exc)}"})

    async def handle_pause(self) -> None:
        """Pause recording."""
        if self.is_recording and not self.is_paused:
            self.is_paused = True
            self.pause_start = time.time()
            await self.send_message("status", {"status": "paused", "message": "Recording paused"})

    async def handle_resume(self) -> None:
        """Resume recording."""
        if self.is_recording and self.is_paused:
            self.is_paused = False
            if self.pause_start is not None:
                self.total_paused_duration += time.time() - self.pause_start
                self.pause_start = None
            await self.send_message("status", {"status": "recording", "message": "Recording resumed"})

    async def handle_stop(self) -> None:
        """Stop recording and finalize transcription."""
        self.is_recording = False
        self.is_paused = False

        if self.pause_start is not None:
            self.total_paused_duration += time.time() - self.pause_start
            self.pause_start = None

        gemini_active = gemini_service.is_gemini_active()
        full_audio = self.buffer.get_full_session_audio() if gemini_active else None
        can_fast_full_pass = full_audio is not None and len(full_audio) <= settings.SAMPLE_RATE * 45

        if can_fast_full_pass:
            await self._cancel_worker()
        else:
            await self._wait_for_worker()

        final_transcript = ""
        used_full_gemini = False

        async with self._process_lock:
            if can_fast_full_pass and full_audio is not None:
                full_result = await transcribe_audio(full_audio, self.requested_language, is_partial=False)
                if full_result.get("text"):
                    final_transcript = full_result["text"]
                    if full_result.get("language"):
                        self.detected_language = full_result["language"]
                    used_full_gemini = True

            if not used_full_gemini:
                while self.buffer.has_enough_for_chunk():
                    chunk = self.buffer.get_chunk_for_processing()
                    if chunk is None:
                        break
                    self.buffer.advance()
                    await self._finalize_chunk(chunk)

                remaining = self.buffer.get_remaining_audio()
                if remaining is not None and len(remaining) > 0:
                    self.buffer.advance_to_end()
                    await self._finalize_chunk(remaining)

                final_transcript = self.buffer.get_finalized_transcript()

        await self.send_message(
            "final_transcript",
            {
                "text": final_transcript,
                "language": self.detected_language,
                "duration": round(self.get_recording_duration(), 2),
            },
        )
        await self.send_message("status", {"status": "stopped", "message": "Recording stopped"})

    async def handle_audio_chunk(self, audio_data: bytes) -> None:
        """Validate, decode, buffer, and schedule non-blocking processing."""
        if not self.is_recording or self.is_paused:
            return
        if not audio_data:
            await self.send_message("error", {"message": "Empty audio chunk received"})
            return
        if len(audio_data) > settings.MAX_AUDIO_CHUNK_BYTES:
            await self.send_message("error", {"message": "Audio chunk exceeds maximum allowed size"})
            return

        audio_np = audio_bytes_to_numpy(audio_data, settings.SAMPLE_RATE)
        if audio_np is None or len(audio_np) == 0:
            await self.send_message("error", {"message": "Invalid or unsupported audio data"})
            return

        self.buffer.add_audio(audio_np)

        if (self.buffer.has_enough_for_chunk() or self.buffer.has_enough_for_partial()) and (
            self._worker_task is None or self._worker_task.done()
        ):
            self._worker_task = asyncio.create_task(self._run_processing_worker())

    async def _run_processing_worker(self) -> None:
        """Background worker that processes buffered chunks without stalling WS receive."""
        async with self._process_lock:
            try:
                await self._process_buffered_audio()
            except Exception as exc:
                logger.error("Audio processing worker error: %s", exc)

    async def _process_buffered_audio(self) -> None:
        """Process finalized chunks and emit progressive partial text."""
        while self.is_recording and self.buffer.has_enough_for_chunk():
            chunk = self.buffer.get_chunk_for_processing()
            if chunk is None:
                break
            new_text = await self._finalize_chunk(chunk)
            self.buffer.advance()
            if new_text:
                await self.send_message(
                    "transcription",
                    {
                        "text": new_text,
                        "full_text": self.buffer.get_finalized_transcript(),
                        "is_partial": False,
                        "language": self.detected_language,
                    },
                )

        if (
            not gemini_service.is_gemini_active()
            and self.is_recording
            and not self.is_paused
            and self.buffer.has_enough_for_partial()
        ):
            partial_audio = self.buffer.get_partial_audio()
            if partial_audio is not None:
                result = await transcribe_audio(partial_audio, self.requested_language, is_partial=True)
                if result["text"] and self.is_recording:
                    partial = self.buffer.set_partial(result["text"])
                    self._update_detected_language(result.get("language"))
                    if partial:
                        await self.send_message(
                            "transcription",
                            {
                                "text": partial,
                                "full_text": self.buffer.get_full_transcript(),
                                "is_partial": True,
                                "language": self.detected_language,
                            },
                        )

    def get_recording_duration(self) -> float:
        """Get active recording duration in seconds (excluding paused intervals)."""
        if self.start_time is None:
            return 0.0
        paused = self.total_paused_duration
        if self.is_paused and self.pause_start is not None:
            paused += time.time() - self.pause_start
        return max(0.0, time.time() - self.start_time - paused)

    async def cleanup(self) -> None:
        """Release worker task and buffer resources on disconnect."""
        self.is_recording = False
        await self._cancel_worker()
        self.buffer.reset()


async def _dispatch_text_message(session: TranscriptionSession, raw_text: str) -> None:
    """Parse and dispatch a JSON control/audio WebSocket frame."""
    try:
        data = json.loads(raw_text)
    except json.JSONDecodeError:
        await session.send_message("error", {"message": "Invalid JSON"})
        return

    if not isinstance(data, dict):
        await session.send_message("error", {"message": "JSON payload must be an object"})
        return

    msg_type = data.get("type", "")
    if msg_type == "start":
        await session.handle_start(language=data.get("language"))
    elif msg_type == "pause":
        await session.handle_pause()
    elif msg_type == "resume":
        await session.handle_resume()
    elif msg_type == "stop":
        await session.handle_stop()
    elif msg_type == "ping":
        await session.send_message("pong", {})
    elif msg_type == "audio":
        audio_b64 = data.get("audio", "")
        if not isinstance(audio_b64, str) or not audio_b64:
            await session.send_message("error", {"message": "Missing audio data"})
            return
        try:
            audio_bytes = base64.b64decode(audio_b64, validate=True)
        except (binascii.Error, ValueError):
            await session.send_message("error", {"message": "Invalid base64 audio payload"})
            return
        await session.handle_audio_chunk(audio_bytes)
    else:
        await session.send_message("error", {"message": f"Unknown message type: {msg_type}"})


async def websocket_transcribe(websocket: WebSocket) -> None:
    """Main WebSocket handler for /ws/transcribe."""
    await websocket.accept()
    session = TranscriptionSession(websocket)

    logger.info("WebSocket client connected")
    await session.send_message(
        "status",
        {"status": "connected", "message": "Connected to transcription server"},
    )

    try:
        while True:
            try:
                message = await websocket.receive()
            except WebSocketDisconnect:
                logger.info("WebSocket client disconnected")
                break

            if message.get("type") == "websocket.disconnect":
                logger.info("WebSocket disconnect frame received")
                break

            if message.get("text") is not None:
                await _dispatch_text_message(session, message["text"])
            elif message.get("bytes") is not None:
                await session.handle_audio_chunk(message["bytes"])

    except WebSocketDisconnect:
        logger.info("WebSocket client disconnected")
    except Exception as exc:
        logger.error("WebSocket error: %s", exc)
        try:
            await session.send_message("error", {"message": "Server error occurred"})
        except Exception:
            pass
    finally:
        await session.cleanup()
        logger.info("WebSocket session cleaned up")
