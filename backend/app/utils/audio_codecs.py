"""Audio decoding, encoding, resampling, and silence detection utilities."""

import io
import logging
import shutil
import subprocess
import tempfile
import wave
from pathlib import Path
from typing import Optional

import numpy as np

logger = logging.getLogger(__name__)


def _looks_like_container(audio_bytes: bytes) -> bool:
    """Check magic bytes for common audio containers (WebM, Ogg, FLAC, MP3/ID3, MP4)."""
    if len(audio_bytes) < 12:
        return False
    return (
        audio_bytes[:4] == b"\x1a\x45\xdf\xa3"
        or audio_bytes[:4] == b"OggS"
        or audio_bytes[:4] == b"fLaC"
        or audio_bytes[:3] == b"ID3"
        or audio_bytes[4:8] == b"ftyp"
    )


def simple_resample(audio: np.ndarray, orig_sr: int, target_sr: int) -> np.ndarray:
    """Resample mono audio via linear interpolation when sample rates differ."""
    if orig_sr == target_sr or len(audio) == 0:
        return audio
    duration = len(audio) / orig_sr
    target_len = int(duration * target_sr)
    if target_len == 0:
        return np.array([], dtype=np.float32)
    indices = np.linspace(0, len(audio) - 1, target_len)
    return np.interp(indices, np.arange(len(audio)), audio).astype(np.float32)


def decode_pcm16(audio_bytes: bytes) -> Optional[np.ndarray]:
    """Decode raw PCM 16-bit little-endian bytes to normalized float32 mono audio."""
    if len(audio_bytes) < 2:
        return None
    return np.frombuffer(audio_bytes, dtype=np.int16).astype(np.float32) / 32768.0


def decode_wav(audio_bytes: bytes, target_sr: int = 16000) -> Optional[np.ndarray]:
    """Decode WAV bytes to normalized float32 mono audio at target_sr."""
    buf = io.BytesIO(audio_bytes)
    with wave.open(buf, "rb") as wf:
        n_channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        framerate = wf.getframerate()
        raw_data = wf.readframes(wf.getnframes())

    if sampwidth == 2:
        dtype = np.int16
        scale = 32768.0
    elif sampwidth == 4:
        dtype = np.int32
        scale = 2147483648.0
    else:
        return None

    audio = np.frombuffer(raw_data, dtype=dtype).astype(np.float32)
    if n_channels > 1:
        audio = audio.reshape(-1, n_channels).mean(axis=1)
    audio /= scale

    if framerate != target_sr:
        audio = simple_resample(audio, framerate, target_sr)
    return audio


def _decode_with_pyav(audio_bytes: bytes, sample_rate: int = 16000) -> Optional[np.ndarray]:
    """Decode container audio bytes using PyAV (bundled FFmpeg libs)."""
    try:
        import av

        container = av.open(io.BytesIO(audio_bytes))
        resampler = av.AudioResampler(format="flt", layout="mono", rate=sample_rate)
        chunks = []
        for frame in container.decode(audio=0):
            for rf in resampler.resample(frame):
                chunks.append(rf.to_ndarray().reshape(-1).astype(np.float32))
        container.close()
        return np.concatenate(chunks) if chunks else None
    except Exception as exc:
        logger.debug("PyAV decode failed: %s", exc)
        return None


def convert_container_to_pcm(audio_bytes: bytes, sample_rate: int = 16000) -> Optional[np.ndarray]:
    """Convert WebM/Opus or other container audio to float32 PCM (PyAV first, ffmpeg fallback)."""
    decoded = _decode_with_pyav(audio_bytes, sample_rate)
    if decoded is not None and len(decoded) > 0:
        return decoded

    if not shutil.which("ffmpeg"):
        return None

    tmp_in_path: Optional[str] = None
    tmp_out_path: Optional[str] = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".webm", delete=False) as tmp_in:
            tmp_in.write(audio_bytes)
            tmp_in_path = tmp_in.name

        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp_out:
            tmp_out_path = tmp_out.name

        result = subprocess.run(
            [
                "ffmpeg", "-y", "-i", tmp_in_path,
                "-ar", str(sample_rate),
                "-ac", "1",
                "-f", "wav",
                tmp_out_path,
            ],
            capture_output=True,
            timeout=30,
        )
        if result.returncode != 0:
            logger.warning("ffmpeg conversion failed: %s", result.stderr.decode(errors="ignore")[:200])
            return None

        return decode_wav(Path(tmp_out_path).read_bytes(), sample_rate)
    except Exception as exc:
        logger.error("Container audio conversion error: %s", exc)
        return None
    finally:
        for path_str in (tmp_in_path, tmp_out_path):
            if path_str:
                try:
                    Path(path_str).unlink(missing_ok=True)
                except Exception:
                    pass


def audio_bytes_to_numpy(audio_bytes: bytes, sample_rate: int = 16000) -> Optional[np.ndarray]:
    """Convert incoming WAV, container, or raw PCM16 bytes to mono float32 numpy array."""
    if not audio_bytes or len(audio_bytes) < 100:
        return None

    try:
        if audio_bytes[:4] == b"RIFF":
            return decode_wav(audio_bytes, sample_rate)
        if _looks_like_container(audio_bytes):
            decoded = convert_container_to_pcm(audio_bytes, sample_rate)
            if decoded is not None:
                return decoded
        if len(audio_bytes) % 2 == 0:
            return decode_pcm16(audio_bytes)
        return None
    except Exception as exc:
        logger.warning("Audio decode failed: %s", exc)
        return None


def numpy_to_wav_bytes(audio_data: np.ndarray, sample_rate: int = 16000) -> bytes:
    """Encode float32 mono numpy audio into PCM16 WAV bytes."""
    clipped = np.clip(audio_data, -1.0, 1.0)
    pcm16 = (clipped * 32767.0).astype(np.int16)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm16.tobytes())
    return buf.getvalue()


def _remove_dc_offset(audio_data: np.ndarray) -> np.ndarray:
    """Remove constant DC bias (estimated via median) without shifting zero-baseline bursts."""
    if audio_data is None or len(audio_data) < 400:
        return audio_data
    median = float(np.median(audio_data))
    if abs(median) < 0.0015:
        return audio_data
    return (audio_data - median).astype(np.float32)


def trim_silence(audio_data: np.ndarray, threshold: float = 0.0006, pad_samples: int = 4800) -> np.ndarray:
    """Trim leading and trailing silence while retaining generous padding for soft speech edges."""
    if audio_data is None or len(audio_data) == 0:
        return audio_data
    centered = _remove_dc_offset(audio_data)
    active = np.flatnonzero(np.abs(centered) >= threshold)
    if len(active) == 0:
        return centered
    start = max(0, int(active[0]) - pad_samples)
    end = min(len(centered), int(active[-1]) + pad_samples + 1)
    return centered[start:end]


def normalize_audio(
    audio_data: np.ndarray,
    target_rms: float = 0.14,
    max_gain: float = 18.0,
    min_peak: float = 0.0025,
) -> np.ndarray:
    """Apply smooth block-wise RMS normalization with soft peak limiting.

    Lifts quiet speech words cleanly even when louder syllables or clicks occur
    earlier in the same recording, while leaving flat silence untouched.
    """
    if audio_data is None or len(audio_data) == 0:
        return audio_data

    centered = _remove_dc_offset(audio_data)
    peak = float(np.max(np.abs(centered)))
    if peak < min_peak:
        return centered

    n = len(centered)
    block = 800  # 50ms at 16 kHz
    if n <= block:
        rms = float(np.sqrt(np.mean(centered ** 2)))
        if rms < 0.0012:
            return centered
        gain = min(max_gain, target_rms / max(rms, 1e-6))
        boosted = centered * gain
    else:
        n_blocks = int(np.ceil(n / block))
        centers = np.empty(n_blocks, dtype=np.float32)
        gains = np.empty(n_blocks, dtype=np.float32)
        for idx in range(n_blocks):
            start = idx * block
            end = min(n, start + block)
            seg = centered[start:end]
            seg_rms = float(np.sqrt(np.mean(seg ** 2)))
            centers[idx] = (start + end) * 0.5
            if seg_rms < 0.0012:
                gains[idx] = 1.0
            else:
                gains[idx] = min(max_gain, max(0.85, target_rms / seg_rms))
        sample_gain = np.interp(np.arange(n, dtype=np.float32), centers, gains).astype(np.float32)
        boosted = centered * sample_gain

    # Soft-knee limiter above 0.80 prevents harsh clipping on sharp transients
    abs_val = np.abs(boosted)
    limited = np.where(
        abs_val > 0.80,
        np.sign(boosted) * (0.80 + 0.15 * np.tanh((abs_val - 0.80) / 0.25)),
        boosted,
    )
    return np.clip(limited, -0.98, 0.98).astype(np.float32)


def is_silent(
    audio: np.ndarray,
    threshold: float = 0.0007,
    peak_threshold: float = 0.0025,
) -> bool:
    """Check if audio chunk is dead silence using DC-centered RMS and peak amplitude."""
    if audio is None or len(audio) == 0:
        return True
    centered = _remove_dc_offset(audio)
    rms = float(np.sqrt(np.mean(centered ** 2)))
    peak = float(np.max(np.abs(centered)))
    return rms < threshold and peak < peak_threshold
