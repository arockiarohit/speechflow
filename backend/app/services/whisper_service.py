"""Faster-Whisper transcription service and unified audio transcription entrypoint."""

import asyncio
import logging
import os
from typing import Optional

import numpy as np

from app.config import get_settings
from app.utils.audio_codecs import (
    audio_bytes_to_numpy,
    convert_container_to_pcm,
    decode_pcm16,
    is_silent,
    normalize_audio,
)
from app.utils.language import detect_mixed_language

logger = logging.getLogger(__name__)
settings = get_settings()

_model = None
_model_lock: Optional[asyncio.Lock] = None

# Backward-compatible aliases for tests and external callers
_decode_pcm16 = decode_pcm16
convert_webm_to_pcm = convert_container_to_pcm

_HINGLISH_PROMPT = (
    "नमस्ते, hello, how are you? यह एक mixed Hindi-English conversation है। "
    "Please transcribe accurately with proper punctuation."
)


def _get_lock() -> asyncio.Lock:
    """Lazy-create an asyncio lock bound to the active loop."""
    global _model_lock
    if _model_lock is None:
        _model_lock = asyncio.Lock()
    return _model_lock


async def load_model():
    """Load Faster-Whisper model (singleton) without blocking the event loop."""
    global _model
    async with _get_lock():
        if _model is not None:
            return _model

        logger.info(
            "Loading Faster-Whisper model: size=%s, device=%s, compute_type=%s",
            settings.MODEL_SIZE,
            settings.DEVICE,
            settings.COMPUTE_TYPE,
        )
        try:
            def _init_model():
                from faster_whisper import WhisperModel

                kwargs = {"device": settings.DEVICE, "compute_type": settings.COMPUTE_TYPE}
                if settings.DEVICE == "cpu":
                    kwargs["cpu_threads"] = os.cpu_count() or 4
                return WhisperModel(settings.MODEL_SIZE, **kwargs)

            _model = await asyncio.to_thread(_init_model)
            logger.info("Faster-Whisper model loaded successfully")
            return _model
        except Exception as exc:
            logger.error("Failed to load Faster-Whisper model: %s", exc)
            raise


def get_model():
    """Return the loaded model (or None)."""
    return _model


def get_model_info() -> dict:
    """Return model and active transcription provider configuration info."""
    from app.services import gemini_service

    return {
        "model_size": settings.MODEL_SIZE,
        "device": settings.DEVICE,
        "compute_type": settings.COMPUTE_TYPE,
        "language": settings.LANGUAGE,
        "loaded": _model is not None,
        "active_provider": "gemini" if gemini_service.is_gemini_active() else "faster-whisper",
        "gemini_configured": bool(settings.GEMINI_API_KEY.strip()),
        "gemini_model": settings.GEMINI_MODEL,
    }


def _transcribe_sync(
    model,
    audio_data: np.ndarray,
    language: Optional[str],
    is_partial: bool = False,
) -> dict:
    """Run synchronous Faster-Whisper inference (invoked via asyncio.to_thread)."""
    lang_param: Optional[str] = None
    initial_prompt: Optional[str] = None

    if language == "mixed":
        initial_prompt = _HINGLISH_PROMPT
    elif language and language != "auto":
        lang_param = language

    segments_gen, info = model.transcribe(
        audio_data,
        language=lang_param,
        initial_prompt=initial_prompt,
        beam_size=1 if is_partial else 2,
        best_of=1,
        condition_on_previous_text=False,
        vad_filter=True,
        vad_parameters={
            "threshold": 0.20,
            "min_speech_duration_ms": 100,
            "min_silence_duration_ms": 400,
            "speech_pad_ms": 400,
        },
    )

    segments = []
    full_text_parts = []
    for segment in segments_gen:
        if getattr(segment, "no_speech_prob", 0.0) > 0.8 and getattr(segment, "avg_logprob", 0.0) < -1.0:
            continue
        text = segment.text.strip()
        if text:
            segments.append({"start": segment.start, "end": segment.end, "text": text})
            full_text_parts.append(text)

    full_text = " ".join(full_text_parts)
    raw_lang = info.language if info else None

    return {
        "text": full_text,
        "language": detect_mixed_language(full_text, raw_lang),
        "language_probability": float(info.language_probability) if info else 0.0,
        "segments": segments,
    }


async def transcribe_audio(
    audio_data: np.ndarray,
    language: Optional[str] = None,
    is_partial: bool = False,
) -> dict:
    """Transcribe audio asynchronously using Gemini (when configured) or Faster-Whisper."""
    if audio_data is None or len(audio_data) == 0 or is_silent(audio_data):
        return {"text": "", "language": None, "segments": [], "language_probability": 0.0}

    effective_lang = language if language is not None else settings.LANGUAGE

    from app.services import gemini_service

    if gemini_service.is_gemini_active():
        gemini_result = await gemini_service.transcribe_with_gemini(
            audio_data,
            language=effective_lang,
            sample_rate=settings.SAMPLE_RATE,
        )
        if gemini_result is not None:
            return gemini_result
        if settings.TRANSCRIPTION_PROVIDER.strip().lower() == "gemini":
            logger.error("Gemini provider failed and strict gemini mode is enabled")
            return {"text": "", "language": None, "segments": [], "language_probability": 0.0}

    model = get_model() or await load_model()
    if model is None:
        return {"text": "", "language": None, "segments": [], "language_probability": 0.0}

    try:
        normalized = normalize_audio(audio_data)
        return await asyncio.to_thread(_transcribe_sync, model, normalized, effective_lang, is_partial)
    except Exception as exc:
        logger.error("Transcription error: %s", exc)
        return {"text": "", "language": None, "segments": [], "language_probability": 0.0}


__all__ = [
    "audio_bytes_to_numpy",
    "convert_webm_to_pcm",
    "detect_mixed_language",
    "get_model",
    "get_model_info",
    "is_silent",
    "load_model",
    "transcribe_audio",
]
