"""Audio buffering and overlap deduplication utilities."""

import logging
import re
from typing import Optional
import numpy as np

logger = logging.getLogger(__name__)

_PUNCT_STRIP = ".,!?;:\"'()[]{}—–-।"


def _normalize_word(word: str) -> str:
    """Normalize a token for overlap matching across chunks."""
    return word.strip(_PUNCT_STRIP).lower()


def _tokenize_for_overlap(words: list[str]) -> list[tuple[str, int]]:
    """Expand words (including hyphenated compounds) into (normalized_token, word_index) pairs."""
    pairs: list[tuple[str, int]] = []
    for idx, word in enumerate(words):
        cleaned = re.sub(r"[-—–]+", " ", word)
        for part in cleaned.split():
            norm = _normalize_word(part)
            if norm:
                pairs.append((norm, idx))
    return pairs


def _join_transcript_parts(parts: list[str]) -> str:
    """Join transcript chunks cleanly without duplicate spaces."""
    if not parts:
        return ""
    joined = " ".join(p.strip() for p in parts if p and p.strip())
    # Remove stray spaces before standard punctuation
    joined = re.sub(r"\s+([.,!?;:।])", r"\1", joined)
    return re.sub(r"\s+", " ", joined).strip()


class AudioBuffer:
    """Manages audio buffering for near-real-time transcription.

    Accumulates audio samples and yields overlapping windows for
    Faster-Whisper processing, while maintaining finalized vs interim
    transcript state and deduplicating overlapping words.
    """

    def __init__(
        self,
        sample_rate: int = 16000,
        chunk_duration: float = 3.0,
        overlap_duration: float = 0.5,
        partial_interval: float = 0.8,
    ):
        self.sample_rate = sample_rate
        self.chunk_duration = chunk_duration
        self.overlap_duration = overlap_duration
        self.partial_interval = partial_interval

        self.chunk_samples = int(chunk_duration * sample_rate)
        self.overlap_samples = int(overlap_duration * sample_rate)
        self.partial_samples = int(partial_interval * sample_rate)

        self._buffer = np.array([], dtype=np.float32)
        self._session_chunks: list[np.ndarray] = []
        self._session_samples = 0
        self._max_session_samples = int(120 * sample_rate)
        self._processed_up_to = 0  # index in _buffer already finalized
        self._last_partial_len = 0  # buffer length when last partial ran
        self._total_samples = 0  # total samples received across session
        self._finalized_text_parts: list[str] = []
        self._last_partial = ""

    def add_audio(self, audio: np.ndarray) -> None:
        """Append float32 mono audio samples to the buffer."""
        if audio is not None and len(audio) > 0:
            arr = np.asarray(audio, dtype=np.float32)
            self._buffer = np.concatenate([self._buffer, arr])
            self._total_samples += len(arr)
            if self._session_samples < self._max_session_samples:
                remaining_cap = self._max_session_samples - self._session_samples
                take = arr[:remaining_cap]
                self._session_chunks.append(take)
                self._session_samples += len(take)

    def get_full_session_audio(self) -> Optional[np.ndarray]:
        """Return continuous session audio (up to 120s) for final full-utterance reconciliation."""
        if not self._session_chunks or self._session_samples < int(self.sample_rate * 0.25):
            return None
        return np.concatenate(self._session_chunks)

    @property
    def unprocessed_samples(self) -> int:
        """Number of samples not yet finalized."""
        return max(0, len(self._buffer) - self._processed_up_to)

    def has_enough_for_chunk(self) -> bool:
        """Check if enough unprocessed audio is buffered for a finalized chunk."""
        return self.unprocessed_samples >= self.chunk_samples

    def has_enough_for_partial(self) -> bool:
        """Check if enough new audio has arrived for an interim partial update."""
        if self.unprocessed_samples < self.partial_samples:
            return False
        new_since_partial = len(self._buffer) - max(self._processed_up_to, self._last_partial_len)
        return new_since_partial >= self.partial_samples

    def get_chunk_for_processing(self) -> Optional[np.ndarray]:
        """Get the next fixed-size window (including overlap) to finalize."""
        if not self.has_enough_for_chunk():
            return None

        start = max(0, self._processed_up_to - self.overlap_samples)
        end = min(self._processed_up_to + self.chunk_samples, len(self._buffer))
        return self._buffer[start:end].copy()

    def get_partial_audio(self) -> Optional[np.ndarray]:
        """Get current active window for interim partial transcription."""
        if self.unprocessed_samples < int(self.sample_rate * 0.4):
            return None
        start = max(0, self._processed_up_to - self.overlap_samples)
        self._last_partial_len = len(self._buffer)
        return self._buffer[start:].copy()

    def get_remaining_audio(self) -> Optional[np.ndarray]:
        """Get remaining unprocessed audio for final flush on stop."""
        if self._processed_up_to >= len(self._buffer):
            return None
        start = max(0, self._processed_up_to - self.overlap_samples)
        remaining = self._buffer[start:]
        if len(remaining) < int(self.sample_rate * 0.2):
            return None
        return remaining.copy()

    def advance(self) -> None:
        """Advance finalized cursor by one chunk and trim stale audio history."""
        self._processed_up_to = min(self._processed_up_to + self.chunk_samples, len(self._buffer))
        self._last_partial_len = self._processed_up_to

        # Keep at most overlap_samples behind _processed_up_to to bound memory
        keep_from = max(0, self._processed_up_to - self.overlap_samples)
        if keep_from > self.sample_rate * 5:
            self._buffer = self._buffer[keep_from:]
            self._processed_up_to -= keep_from
            self._last_partial_len = max(0, self._last_partial_len - keep_from)

    def advance_to_end(self) -> None:
        """Mark all currently buffered audio as processed."""
        self._processed_up_to = len(self._buffer)
        self._last_partial_len = self._processed_up_to

    def finalize_text(self, text: str) -> str:
        """Add finalized text, deduplicating overlapping words with prior chunks.

        Returns the newly appended portion of text.
        """
        text = text.strip()
        if not text:
            return ""

        new_text = self._remove_overlap(text)
        if new_text:
            self._finalized_text_parts.append(new_text)
        self._last_partial = ""
        return new_text

    def set_partial(self, text: str) -> str:
        """Store interim/partial text deduplicated against finalized text."""
        text = text.strip()
        if not text:
            self._last_partial = ""
            return ""

        new_text = self._remove_overlap(text)
        self._last_partial = new_text
        return new_text

    def get_full_transcript(self) -> str:
        """Get finalized + current partial transcript."""
        parts = list(self._finalized_text_parts)
        if self._last_partial:
            parts.append(self._last_partial)
        return _join_transcript_parts(parts)

    def get_finalized_transcript(self) -> str:
        """Get only the finalized transcript."""
        return _join_transcript_parts(self._finalized_text_parts)

    def _remove_overlap(self, new_text: str) -> str:
        """Remove overlapping words from the beginning of new_text."""
        if not self._finalized_text_parts:
            return new_text

        finalized_words = self.get_finalized_transcript().split()
        new_words = new_text.split()
        if not finalized_words or not new_words:
            return new_text

        tail_pairs = _tokenize_for_overlap(finalized_words[-25:])
        new_pairs = _tokenize_for_overlap(new_words)
        if not tail_pairs or not new_pairs:
            return new_text

        tail_norms = [p[0] for p in tail_pairs]
        new_norms = [p[0] for p in new_pairs]

        best_overlap = 0
        max_len = min(len(tail_norms), len(new_norms))
        for overlap_len in range(1, max_len + 1):
            if tail_norms[-overlap_len:] == new_norms[:overlap_len]:
                # Ensure we do not split inside a hyphenated word
                if overlap_len == len(new_pairs) or new_pairs[overlap_len][1] != new_pairs[overlap_len - 1][1]:
                    best_overlap = overlap_len

        if best_overlap > 0:
            last_matched_word_idx = new_pairs[best_overlap - 1][1]
            return " ".join(new_words[last_matched_word_idx + 1:]).strip()

        # Check if new_text is an exact repeat of the tail of finalized text
        tail_str = " ".join(tail_norms)
        new_str = " ".join(new_norms)
        if new_str and len(new_norms) >= 2 and tail_str.endswith(new_str):
            return ""

        return new_text

    def reset(self) -> None:
        """Reset the buffer for a new recording session."""
        self._buffer = np.array([], dtype=np.float32)
        self._session_chunks = []
        self._session_samples = 0
        self._processed_up_to = 0
        self._last_partial_len = 0
        self._total_samples = 0
        self._finalized_text_parts = []
        self._last_partial = ""

    @property
    def duration_seconds(self) -> float:
        """Total audio duration buffered in this session."""
        return self._total_samples / self.sample_rate if self.sample_rate > 0 else 0.0
