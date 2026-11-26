"""Optional Google Gemini API audio transcription service.

Used only when GEMINI_API_KEY is configured; Faster-Whisper remains the
default open-source transcription engine and fallback.
"""

import asyncio
import base64
import json
import logging
import re
from typing import Optional

import httpx
import numpy as np

from app.config import get_settings
from app.utils.audio_codecs import normalize_audio, numpy_to_wav_bytes, trim_silence
from app.utils.language import infer_language_from_text

logger = logging.getLogger(__name__)
settings = get_settings()

_GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
_GEMINI_ENDPOINT = _GEMINI_BASE + "/{model}:generateContent"
_FALLBACK_MODELS = ("gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-3.5-transcribe", "gemini-3.5-flash")
_HEDGE_DELAY_S = 3.0

_http_client: Optional[httpx.AsyncClient] = None

# Keep alias for unit tests and internal callers
_infer_language_from_text = infer_language_from_text


def _get_http_client() -> httpx.AsyncClient:
    """Return a shared HTTP keep-alive AsyncClient to avoid repeated TLS handshakes."""
    global _http_client
    if _http_client is None or _http_client.is_closed:
        _http_client = httpx.AsyncClient(
            timeout=httpx.Timeout(12.0, connect=5.0),
            limits=httpx.Limits(max_keepalive_connections=10, max_connections=20, keepalive_expiry=120.0),
        )
    return _http_client


async def warmup_gemini_client() -> None:
    """Pre-establish TLS connection to Gemini endpoint while user begins speaking."""
    if not is_gemini_active():
        return
    api_key = settings.GEMINI_API_KEY.strip()
    try:
        client = _get_http_client()
        await client.get(
            f"{_GEMINI_BASE}?pageSize=1",
            headers={"x-goog-api-key": api_key},
            timeout=3.0,
        )
    except Exception:
        pass


async def close_gemini_client() -> None:
    """Close shared Gemini HTTP client cleanly on shutdown."""
    global _http_client
    if _http_client is not None and not _http_client.is_closed:
        await _http_client.aclose()
    _http_client = None


def is_gemini_active() -> bool:
    """Return True when Gemini is configured and enabled by TRANSCRIPTION_PROVIDER."""
    provider = settings.TRANSCRIPTION_PROVIDER.strip().lower()
    return bool(settings.GEMINI_API_KEY.strip()) and provider in ("auto", "gemini")


def _build_prompt(language: Optional[str], json_mode: bool = True) -> str:
    """Build concise, unbiased multilingual transcription prompt."""
    mode_instructions = {
        "en": "Audio is strictly English. Transcribe 100% in standard English (Latin alphabet only).",
        "hi": "Audio is strictly Hindi. Transcribe 100% in Hindi Devanagari script (never Urdu/Arabic script).",
        "ta": "Audio is strictly Tamil. Transcribe 100% in Tamil script (தமிழ்), never Hindi or Romanized text.",
        "mixed": "Audio is mixed Hindi-English. Transcribe Hindi in Devanagari and English in Latin script.",
        "ta-en": "Audio is mixed Tamil-English. Transcribe Tamil in Tamil script (தமிழ்) and English in Latin script.",
    }
    lang_instruction = mode_instructions.get(
        language or "",
        "Identify the exact spoken language(s) accurately: English ('en'), Tamil ('ta'), Hindi ('hi'), "
        "Telugu ('te'), Malayalam ('ml'), Kannada ('kn'), Marathi ('mr'), Bengali ('bn'), or mixed pairs "
        "('ta-en' for Tamil+English, 'mixed' for Hindi+English). Never force Tamil or Dravidian languages "
        "into Hindi/Hinglish. Write each language in its native script (Tamil in தமிழ், Hindi in Devanagari).",
    )

    base_prompt = (
        f"Transcribe EVERY spoken word verbatim from start to finish with proper punctuation, "
        f"including quiet, soft, fast, or short words. {lang_instruction} "
        "Do not omit words, translate, or invent un-spoken text; return empty text if completely silent."
    )
    if json_mode:
        return base_prompt + ' Return JSON: {"text": string, "language": string|null}.'
    return base_prompt + " Output only the transcribed text."


def _parse_gemini_output(raw_text: str, language_hint: Optional[str] = None) -> dict:
    """Extract text and language from Gemini JSON or plain-text output."""
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)

    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            text = str(parsed.get("text") or "").strip()
            lang = parsed.get("language")
            lang_str = str(lang).strip().lower() if lang else None
            if text:
                lang_str = infer_language_from_text(text, lang_str) or lang_str
            return {"text": text, "language": lang_str if text else None}
    except json.JSONDecodeError:
        pass

    return {
        "text": cleaned,
        "language": infer_language_from_text(cleaned, language_hint),
    }


def _candidate_models() -> list[str]:
    """Build ordered, deduplicated list of Gemini models to try."""
    models = []
    for m in (settings.GEMINI_MODEL.strip(), *_FALLBACK_MODELS):
        if m and m not in models:
            models.append(m)
    return models


def _build_generation_config(model_name: str, use_minimal_thinking: bool = True) -> tuple[dict, bool]:
    """Build generationConfig compatible with the target Gemini model."""
    supports_json = "transcribe" not in model_name
    gen_config: dict = {"temperature": 0.0}
    if supports_json:
        gen_config["responseMimeType"] = "application/json"
    if use_minimal_thinking and supports_json and ("gemini-3" in model_name or "flash" in model_name):
        gen_config["thinkingConfig"] = {"thinkingLevel": "minimal"}
    return gen_config, supports_json


async def _call_single_model(
    client: httpx.AsyncClient,
    api_key: str,
    model_name: str,
    audio_b64: str,
    language: Optional[str],
) -> tuple[str, Optional[dict]]:
    """Call one Gemini model. Returns (status_kind: 'ok'|'retryable'|'fatal', result)."""
    gen_config, supports_json = _build_generation_config(model_name, use_minimal_thinking=True)
    payload = {
        "contents": [
            {
                "parts": [
                    {"text": _build_prompt(language, json_mode=supports_json)},
                    {"inline_data": {"mime_type": "audio/wav", "data": audio_b64}},
                ]
            }
        ],
        "generationConfig": gen_config,
    }
    headers = {"Content-Type": "application/json", "x-goog-api-key": api_key}
    url = _GEMINI_ENDPOINT.format(model=model_name)

    try:
        resp = await client.post(url, headers=headers, json=payload)
        if resp.status_code == 400 and "thinkingConfig" in gen_config:
            gen_config_no_think, _ = _build_generation_config(model_name, use_minimal_thinking=False)
            payload["generationConfig"] = gen_config_no_think
            resp = await client.post(url, headers=headers, json=payload)
    except (httpx.TimeoutException, httpx.TransportError) as exc:
        logger.warning("Gemini model %s request failed (%s)", model_name, type(exc).__name__)
        return ("retryable", None)
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        logger.warning("Gemini transcription error (%s)", type(exc).__name__)
        return ("fatal", None)

    if resp.status_code == 200:
        candidates = resp.json().get("candidates") or []
        if not candidates:
            return ("ok", {"text": "", "language": None, "segments": [], "language_probability": 0.0})

        parts = (candidates[0].get("content") or {}).get("parts") or []
        raw_text = "".join(str(p.get("text", "")) for p in parts).strip()
        if not raw_text:
            return ("ok", {"text": "", "language": None, "segments": [], "language_probability": 0.0})

        parsed = _parse_gemini_output(raw_text, language_hint=language)
        return (
            "ok",
            {
                "text": parsed["text"],
                "language": parsed["language"],
                "language_probability": 1.0 if parsed["text"] else 0.0,
                "segments": [],
                "provider": f"gemini:{model_name}",
            },
        )

    status_kind = "retryable" if resp.status_code in (404, 429, 500, 503) else "fatal"
    logger.warning("Gemini model %s returned HTTP %s", model_name, resp.status_code)
    return (status_kind, None)


async def transcribe_with_gemini(
    audio_data: np.ndarray,
    language: Optional[str] = None,
    sample_rate: int = 16000,
) -> Optional[dict]:
    """Transcribe audio via Gemini using pooled HTTP and tail-latency hedging."""
    api_key = settings.GEMINI_API_KEY.strip()
    if not api_key:
        return None

    trimmed = normalize_audio(trim_silence(audio_data))
    audio_b64 = base64.b64encode(numpy_to_wav_bytes(trimmed, sample_rate)).decode("ascii")
    client = _get_http_client()
    models = _candidate_models()
    if not models:
        return None

    active_tasks: dict[asyncio.Task, str] = {}
    idx = 0

    def _spawn(model_name: str) -> None:
        task = asyncio.create_task(_call_single_model(client, api_key, model_name, audio_b64, language))
        active_tasks[task] = model_name

    _spawn(models[0])
    idx = 1

    try:
        while active_tasks:
            timeout = _HEDGE_DELAY_S if idx == 1 and len(models) > 1 else None
            done, _ = await asyncio.wait(
                active_tasks.keys(),
                timeout=timeout,
                return_when=asyncio.FIRST_COMPLETED,
            )

            if not done and idx < len(models):
                logger.info("Hedging Gemini request with %s after %.1fs wait", models[idx], _HEDGE_DELAY_S)
                _spawn(models[idx])
                idx += 1
                continue

            for task in done:
                active_tasks.pop(task, None)
                try:
                    kind, result = task.result()
                except asyncio.CancelledError:
                    continue
                except Exception:
                    kind, result = ("retryable", None)

                if kind == "ok":
                    return result
                if kind == "fatal":
                    return None
                if idx < len(models):
                    _spawn(models[idx])
                    idx += 1

        logger.warning("All Gemini candidate models unavailable")
        return None
    finally:
        for t in list(active_tasks.keys()):
            if not t.done():
                t.cancel()
        if active_tasks:
            await asyncio.gather(*active_tasks.keys(), return_exceptions=True)
