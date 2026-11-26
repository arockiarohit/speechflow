"""Shared script and language detection helpers."""

import re
from typing import Optional

_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
_TAMIL_RE = re.compile(r"[\u0B80-\u0BFF]")
_TELUGU_RE = re.compile(r"[\u0C00-\u0C7F]")
_KANNADA_RE = re.compile(r"[\u0C80-\u0CFF]")
_MALAYALAM_RE = re.compile(r"[\u0D00-\u0D7F]")
_LATIN_WORD_RE = re.compile(r"\b[A-Za-z]{2,}\b")

_INDIC_SCRIPT_RULES: tuple[tuple[re.Pattern[str], str, str], ...] = (
    (_TAMIL_RE, "ta", "ta-en"),
    (_TELUGU_RE, "te", "te-en"),
    (_KANNADA_RE, "kn", "kn-en"),
    (_MALAYALAM_RE, "ml", "ml-en"),
)


def infer_language_from_text(text: str, hint: Optional[str] = None) -> Optional[str]:
    """Infer or normalize an ISO/mixed language code from transcribed script characters."""
    if not text:
        return None

    latin_words = _LATIN_WORD_RE.findall(text)
    has_latin_phrase = len(latin_words) >= 2

    for pattern, mono_code, mixed_code in _INDIC_SCRIPT_RULES:
        if len(pattern.findall(text)) >= 2:
            return mixed_code if has_latin_phrase else mono_code

    dev_chars = _DEVANAGARI_RE.findall(text)
    if len(dev_chars) >= 3 and has_latin_phrase:
        return "mixed"
    if len(dev_chars) >= 2 and not latin_words:
        return "hi"

    if hint and hint not in ("auto", ""):
        # Normalize Indic Devanagari text mislabeled as Urdu/Nepali
        if dev_chars and hint in ("ur", "ne"):
            return "hi"
        return hint

    if latin_words and not dev_chars:
        return "en"
    return None


def detect_mixed_language(text: str, fallback_lang: Optional[str]) -> Optional[str]:
    """Flag Devanagari + English text as 'mixed'; otherwise preserve fallback_lang."""
    if not text:
        return fallback_lang
    dev_chars = _DEVANAGARI_RE.findall(text)
    latin_words = _LATIN_WORD_RE.findall(text)
    if len(dev_chars) >= 3 and len(latin_words) >= 2:
        return "mixed"
    return fallback_lang
