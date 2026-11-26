"""Comprehensive backend test suite for SpeechFlow."""

from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import numpy as np
import pytest
import pytest_asyncio
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.main import app


# ---- Async In-Memory DB Fixture for Integration Tests ----

@pytest_asyncio.fixture
async def test_db_engine():
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield engine
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
    await engine.dispose()


@pytest_asyncio.fixture
async def async_client(test_db_engine):
    session_factory = async_sessionmaker(
        test_db_engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )

    async def override_get_db():
        async with session_factory() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise
            finally:
                await session.close()

    app.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client
    app.dependency_overrides.clear()


# ---- Unit Tests for Audio Buffer ----

class TestAudioBuffer:
    """Test AudioBuffer windowing, partial/finalized tracking, and deduplication."""

    def test_create_buffer(self):
        from app.utils.audio import AudioBuffer

        buf = AudioBuffer(sample_rate=16000, chunk_duration=3.0, overlap_duration=0.5)
        assert buf.sample_rate == 16000
        assert buf.chunk_samples == 48000
        assert buf.overlap_samples == 8000

    def test_add_audio_and_duration(self):
        from app.utils.audio import AudioBuffer

        buf = AudioBuffer(sample_rate=16000, chunk_duration=3.0, overlap_duration=0.5)
        buf.add_audio(np.random.randn(16000).astype(np.float32))
        assert len(buf._buffer) == 16000
        assert abs(buf.duration_seconds - 1.0) < 0.01

    def test_chunk_and_partial_thresholds(self):
        from app.utils.audio import AudioBuffer

        buf = AudioBuffer(
            sample_rate=16000,
            chunk_duration=3.0,
            overlap_duration=0.5,
            partial_interval=0.8,
        )
        buf.add_audio(np.random.randn(16000).astype(np.float32))  # 1.0s
        assert buf.has_enough_for_partial()
        assert not buf.has_enough_for_chunk()

        buf.add_audio(np.random.randn(32000).astype(np.float32))  # +2.0s = 3.0s
        assert buf.has_enough_for_chunk()

    def test_get_chunk_and_advance(self):
        from app.utils.audio import AudioBuffer

        buf = AudioBuffer(sample_rate=16000, chunk_duration=3.0, overlap_duration=0.5)
        buf.add_audio(np.random.randn(48000).astype(np.float32))

        chunk = buf.get_chunk_for_processing()
        assert chunk is not None
        assert len(chunk) == 48000

        buf.advance()
        assert not buf.has_enough_for_chunk()

    def test_finalize_text_dedup_with_punctuation(self):
        from app.utils.audio import AudioBuffer

        buf = AudioBuffer()
        r1 = buf.finalize_text("Hello world, how are you?")
        assert r1 == "Hello world, how are you?"

        # Overlap repeats words with slightly different punctuation/casing
        r2 = buf.finalize_text("How are you doing today?")
        assert r2 == "doing today?"
        assert buf.get_finalized_transcript() == "Hello world, how are you? doing today?"

    def test_finalize_text_hindi_english_dedup(self):
        from app.utils.audio import AudioBuffer

        buf = AudioBuffer()
        r1 = buf.finalize_text("नमस्ते, आज की meeting")
        assert r1 == "नमस्ते, आज की meeting"

        r2 = buf.finalize_text("आज की meeting बहुत अच्छी रही")
        assert r2 == "बहुत अच्छी रही"

    def test_finalize_text_hyphenated_dedup(self):
        from app.utils.audio import AudioBuffer

        buf = AudioBuffer()
        buf.finalize_text("Welcome to SpeechFlow real time.")
        r2 = buf.finalize_text("real-time speech to text testing.")
        assert r2 == "speech to text testing."
        assert buf.get_finalized_transcript() == "Welcome to SpeechFlow real time. speech to text testing."

    def test_partial_vs_finalized_separation(self):
        from app.utils.audio import AudioBuffer

        buf = AudioBuffer()
        buf.finalize_text("First sentence.")
        partial = buf.set_partial("First sentence. Working on")
        assert partial == "Working on"
        assert buf.get_finalized_transcript() == "First sentence."
        assert buf.get_full_transcript() == "First sentence. Working on"

    def test_reset(self):
        from app.utils.audio import AudioBuffer

        buf = AudioBuffer()
        buf.add_audio(np.random.randn(16000).astype(np.float32))
        buf.finalize_text("test")
        buf.reset()
        assert len(buf._buffer) == 0
        assert buf.duration_seconds == 0.0
        assert buf.get_finalized_transcript() == ""
        assert buf.get_full_session_audio() is None

    def test_full_session_audio_retained_after_advance(self):
        from app.utils.audio import AudioBuffer

        buf = AudioBuffer(sample_rate=16000, chunk_duration=3.0, overlap_duration=0.5)
        buf.add_audio(np.random.randn(96000).astype(np.float32))  # 6 seconds
        buf.advance()
        full = buf.get_full_session_audio()
        assert full is not None
        assert len(full) == 96000


# ---- Unit Tests for Whisper Service ----

class TestWhisperService:
    """Test whisper service utilities and language detection."""

    def test_audio_bytes_to_numpy_empty_or_small(self):
        from app.services.whisper_service import audio_bytes_to_numpy

        assert audio_bytes_to_numpy(b"") is None
        assert audio_bytes_to_numpy(b"\x00" * 50) is None

    def test_audio_bytes_to_numpy_invalid_odd_length(self):
        from app.services.whisper_service import audio_bytes_to_numpy

        # Odd length random bytes are not valid PCM16 and not a valid container
        assert audio_bytes_to_numpy(b"\x01" * 101) is None

    def test_decode_pcm16(self):
        from app.services.whisper_service import _decode_pcm16

        samples = np.array([0, 1000, -1000, 32767], dtype=np.int16)
        result = _decode_pcm16(samples.tobytes())
        assert result is not None
        assert len(result) == 4
        assert abs(result[0]) < 0.001
        assert result[3] > 0.99

    def test_decode_wav(self):
        import io
        import wave
        from app.services.whisper_service import audio_bytes_to_numpy

        buf = io.BytesIO()
        with wave.open(buf, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(16000)
            samples = (np.sin(np.linspace(0, 10, 1600)) * 10000).astype(np.int16)
            wf.writeframes(samples.tobytes())

        decoded = audio_bytes_to_numpy(buf.getvalue(), 16000)
        assert decoded is not None
        assert len(decoded) == 1600

    def test_is_silent(self):
        from app.services.whisper_service import is_silent
        from app.utils.audio_codecs import normalize_audio

        assert is_silent(np.zeros(16000, dtype=np.float32))
        assert is_silent(np.array([], dtype=np.float32))
        assert is_silent(None)
        assert not is_silent(np.random.randn(16000).astype(np.float32))

        # Quiet speech (RMS ~ 0.002, peak 0.015) must NOT be discarded as silence
        quiet = (np.sin(np.linspace(0, 100, 16000)) * 0.015).astype(np.float32)
        assert not is_silent(quiet)
        boosted = normalize_audio(quiet)
        assert float(np.max(np.abs(boosted))) > 0.15

        # Mixed loud-then-soft speech: a loud opening burst must NOT starve soft trailing words
        mixed = np.concatenate([
            (np.sin(np.linspace(0, 80, 4800)) * 0.8).astype(np.float32),
            (np.sin(np.linspace(0, 120, 11200)) * 0.015).astype(np.float32),
        ])
        boosted_mixed = normalize_audio(mixed)
        assert float(np.max(np.abs(boosted_mixed[5600:]))) > 0.12

    def test_detect_mixed_language(self):
        from app.services.whisper_service import detect_mixed_language

        assert detect_mixed_language("Hello everyone, welcome", "en") == "en"
        assert detect_mixed_language("नमस्ते आप कैसे हैं", "hi") == "hi"
        assert detect_mixed_language("नमस्ते, please check this document today", "hi") == "mixed"

    def test_model_info(self):
        from app.services.whisper_service import get_model_info

        info = get_model_info()
        assert {"model_size", "device", "compute_type", "language", "loaded"}.issubset(info.keys())


# ---- Schema Validation Tests ----

class TestSchemas:
    """Test Pydantic schema validation."""

    def test_create_schema_valid(self):
        from app.schemas.transcription import TranscriptionCreate

        data = TranscriptionCreate(
            transcription_text="Hello world",
            language="en",
            duration_seconds=5.0,
        )
        assert data.transcription_text == "Hello world"

    def test_create_schema_invalid(self):
        from app.schemas.transcription import TranscriptionCreate

        with pytest.raises(Exception):
            TranscriptionCreate(language="en")
        with pytest.raises(Exception):
            TranscriptionCreate(transcription_text="")
        with pytest.raises(Exception):
            TranscriptionCreate(transcription_text="test", duration_seconds=-1.0)


# ---- REST CRUD, Database & Dashboard Tests ----

class TestTranscriptionCRUDAndDashboard:
    """Integration tests for REST endpoints, DB persistence, filtering, and dashboard stats."""

    @pytest.mark.asyncio
    async def test_full_crud_lifecycle(self, async_client: AsyncClient):
        # Create
        create_resp = await async_client.post(
            "/api/transcriptions",
            json={
                "transcription_text": "Hello from SpeechFlow integration test.",
                "language": "en",
                "duration_seconds": 12.5,
            },
        )
        assert create_resp.status_code == 201
        created = create_resp.json()
        tid = created["id"]
        assert created["transcription_text"] == "Hello from SpeechFlow integration test."
        assert created["language"] == "en"
        assert created["duration_seconds"] == 12.5

        # Read single
        get_resp = await async_client.get(f"/api/transcriptions/{tid}")
        assert get_resp.status_code == 200
        assert get_resp.json()["id"] == tid

        # Update
        put_resp = await async_client.put(
            f"/api/transcriptions/{tid}",
            json={"transcription_text": "Updated transcript text.", "language": "mixed"},
        )
        assert put_resp.status_code == 200
        updated = put_resp.json()
        assert updated["transcription_text"] == "Updated transcript text."
        assert updated["language"] == "mixed"

        # Verify persisted update
        get_again = await async_client.get(f"/api/transcriptions/{tid}")
        assert get_again.json()["transcription_text"] == "Updated transcript text."

        # Delete
        del_resp = await async_client.delete(f"/api/transcriptions/{tid}")
        assert del_resp.status_code == 204

        # Verify 404 after delete
        missing_resp = await async_client.get(f"/api/transcriptions/{tid}")
        assert missing_resp.status_code == 404

    @pytest.mark.asyncio
    async def test_not_found_and_validation_errors(self, async_client: AsyncClient):
        assert (await async_client.get("/api/transcriptions/99999")).status_code == 404
        assert (
            await async_client.put("/api/transcriptions/99999", json={"transcription_text": "x"})
        ).status_code == 404
        assert (await async_client.delete("/api/transcriptions/99999")).status_code == 404

        # Empty text rejected
        bad_create = await async_client.post(
            "/api/transcriptions",
            json={"transcription_text": "", "language": "en"},
        )
        assert bad_create.status_code == 422

        # Invalid sort_order rejected
        bad_sort = await async_client.get("/api/transcriptions?sort_order=random")
        assert bad_sort.status_code == 422

    @pytest.mark.asyncio
    async def test_search_filter_sort_and_pagination(self, async_client: AsyncClient):
        records = [
            {"transcription_text": "First English meeting notes", "language": "en", "duration_seconds": 10},
            {"transcription_text": "नमस्ते यह हिंदी परीक्षण है", "language": "hi", "duration_seconds": 20},
            {"transcription_text": "आज की meeting बहुत अच्छी रही", "language": "mixed", "duration_seconds": 30},
        ]
        for rec in records:
            r = await async_client.post("/api/transcriptions", json=rec)
            assert r.status_code == 201

        # Search by text
        search_resp = await async_client.get("/api/transcriptions?search=meeting")
        assert search_resp.status_code == 200
        assert search_resp.json()["total"] == 2

        # Filter by language
        hi_resp = await async_client.get("/api/transcriptions?language=hi")
        assert hi_resp.status_code == 200
        assert hi_resp.json()["total"] == 1

        # Filter by today's date
        today = datetime.now(timezone.utc).date().isoformat()
        date_resp = await async_client.get(f"/api/transcriptions?date_from={today}&date_to={today}")
        assert date_resp.status_code == 200
        assert date_resp.json()["total"] == 3

        # Pagination + sorting
        page1 = await async_client.get("/api/transcriptions?page=1&page_size=2&sort_order=oldest")
        assert page1.status_code == 200
        p1_data = page1.json()
        assert p1_data["total"] == 3
        assert p1_data["total_pages"] == 2
        assert len(p1_data["items"]) == 2
        assert p1_data["items"][0]["transcription_text"] == "First English meeting notes"

        page2 = await async_client.get("/api/transcriptions?page=2&page_size=2&sort_order=oldest")
        assert len(page2.json()["items"]) == 1

    @pytest.mark.asyncio
    async def test_dashboard_stats(self, async_client: AsyncClient):
        await async_client.post(
            "/api/transcriptions",
            json={"transcription_text": "Doc 1", "language": "en", "duration_seconds": 15.0},
        )
        await async_client.post(
            "/api/transcriptions",
            json={"transcription_text": "Doc 2", "language": "en", "duration_seconds": 25.0},
        )
        await async_client.post(
            "/api/transcriptions",
            json={"transcription_text": "हिंदी 1", "language": "hi", "duration_seconds": 10.0},
        )

        resp = await async_client.get("/api/dashboard/stats")
        assert resp.status_code == 200
        stats = resp.json()
        assert stats["total_transcriptions"] == 3
        assert stats["today_transcriptions"] == 3
        assert abs(stats["total_duration_seconds"] - 50.0) < 0.01
        assert stats["top_languages"][0]["language"] == "en"
        assert stats["top_languages"][0]["count"] == 2
        assert len(stats["recent_transcriptions"]) == 3


# ---- Health & Root Endpoints ----

class TestHealthEndpoint:
    """Test root and health endpoints."""

    def test_root_and_health(self):
        with patch("app.main.load_model", new_callable=AsyncMock):
            with TestClient(app, raise_server_exceptions=False) as client:
                root_resp = client.get("/")
                assert root_resp.status_code == 200
                assert root_resp.json()["app"] == "SpeechFlow"

                health_resp = client.get("/health")
                assert health_resp.status_code == 200
                data = health_resp.json()
                assert "status" in data
                assert "database" in data
                assert "model" in data


# ---- WebSocket Streaming & Error Tests ----

class TestWebSocketProtocol:
    """Test WebSocket streaming lifecycle, transcription, dedup, and invalid audio."""

    def test_websocket_lifecycle_and_ping(self):
        with patch("app.main.load_model", new_callable=AsyncMock), patch(
            "app.websocket.handler.load_model", new_callable=AsyncMock
        ):
            with TestClient(app) as client:
                with client.websocket_connect("/ws/transcribe") as ws:
                    msg = ws.receive_json()
                    assert msg == {"type": "status", "status": "connected", "message": "Connected to transcription server"}

                    ws.send_json({"type": "ping"})
                    assert ws.receive_json()["type"] == "pong"

                    ws.send_text("not valid json")
                    assert ws.receive_json()["type"] == "error"

                    ws.send_json({"type": "unknown_command"})
                    assert ws.receive_json()["type"] == "error"

    def test_websocket_invalid_audio_rejected(self):
        with patch("app.main.load_model", new_callable=AsyncMock), patch(
            "app.websocket.handler.load_model", new_callable=AsyncMock
        ):
            with TestClient(app) as client:
                with client.websocket_connect("/ws/transcribe") as ws:
                    ws.receive_json()  # connected
                    ws.send_json({"type": "start", "language": "auto"})
                    status_msg = ws.receive_json()
                    assert status_msg["status"] == "recording"

                    # Invalid base64
                    ws.send_json({"type": "audio", "audio": "!!!not-base64!!!"})
                    err1 = ws.receive_json()
                    assert err1["type"] == "error"

                    # Too small / corrupted binary audio
                    ws.send_bytes(b"\x00" * 10)
                    err2 = ws.receive_json()
                    assert err2["type"] == "error"

    def test_websocket_streaming_pause_resume_stop_with_dedup(self):
        # Generate 3.5 seconds of non-silent PCM16 audio (sine wave)
        t = np.linspace(0, 3.5, int(16000 * 3.5), endpoint=False)
        pcm_bytes = (np.sin(2 * np.pi * 440 * t) * 10000).astype(np.int16).tobytes()

        mock_responses = iter([
            {"text": "Hello team, welcome to SpeechFlow", "language": "en", "segments": [], "language_probability": 0.99},
            {"text": "welcome to SpeechFlow today", "language": "en", "segments": [], "language_probability": 0.99},
        ])

        async def fake_transcribe(audio_data, language=None, is_partial=False):
            return next(mock_responses, {"text": "", "language": "en", "segments": [], "language_probability": 0.99})

        with patch("app.main.load_model", new_callable=AsyncMock), patch(
            "app.websocket.handler.load_model", new_callable=AsyncMock
        ), patch("app.services.gemini_service.is_gemini_active", return_value=False), patch(
            "app.websocket.handler.transcribe_audio", side_effect=fake_transcribe
        ):
            with TestClient(app) as client:
                with client.websocket_connect("/ws/transcribe") as ws:
                    ws.receive_json()  # connected

                    ws.send_json({"type": "start", "language": "auto"})
                    assert ws.receive_json()["status"] == "recording"

                    # Send 3.5s audio via binary frame
                    ws.send_bytes(pcm_bytes)
                    t_msg = ws.receive_json()
                    assert t_msg["type"] == "transcription"
                    assert t_msg["is_partial"] is False
                    assert "Hello team, welcome to SpeechFlow" in t_msg["full_text"]

                    # Pause & Resume
                    ws.send_json({"type": "pause"})
                    assert ws.receive_json()["status"] == "paused"

                    ws.send_json({"type": "resume"})
                    assert ws.receive_json()["status"] == "recording"

                    # Stop and verify overlap deduplicated in final transcript
                    ws.send_json({"type": "stop"})
                    final_msg = ws.receive_json()
                    assert final_msg["type"] == "final_transcript"
                    assert final_msg["text"] == "Hello team, welcome to SpeechFlow today"
                    assert final_msg["language"] == "en"

                    stop_status = ws.receive_json()
                    assert stop_status["status"] == "stopped"

    def test_websocket_gemini_full_audio_reconciliation(self):
        t = np.linspace(0, 3.5, int(16000 * 3.5), endpoint=False)
        pcm_bytes = (np.sin(2 * np.pi * 440 * t) * 10000).astype(np.int16).tobytes()

        call_lengths = []

        async def fake_transcribe(audio_data, language=None, is_partial=False):
            call_lengths.append(len(audio_data))
            if len(audio_data) >= int(16000 * 3.4):
                return {"text": "Clean full sentence in English.", "language": "en", "segments": [], "language_probability": 1.0}
            return {"text": "Clean full", "language": "hi", "segments": [], "language_probability": 0.6}

        with patch("app.main.load_model", new_callable=AsyncMock), patch(
            "app.websocket.handler.load_model", new_callable=AsyncMock
        ), patch("app.services.gemini_service.is_gemini_active", return_value=True), patch(
            "app.websocket.handler.transcribe_audio", side_effect=fake_transcribe
        ):
            with TestClient(app) as client:
                with client.websocket_connect("/ws/transcribe") as ws:
                    ws.receive_json()
                    ws.send_json({"type": "start", "language": "auto"})
                    assert ws.receive_json()["status"] == "recording"
                    ws.send_bytes(pcm_bytes)
                    ws.receive_json()
                    ws.send_json({"type": "stop"})
                    final_msg = ws.receive_json()
                    assert final_msg["type"] == "final_transcript"
                    assert final_msg["text"] == "Clean full sentence in English."
                    assert final_msg["language"] == "en"
                    assert ws.receive_json()["status"] == "stopped"
                    assert max(call_lengths) == len(pcm_bytes) // 2


# ---- Config Tests ----

class TestConfig:
    """Test configuration loading."""

    def test_settings_defaults(self):
        from app.config import Settings

        s = Settings(_env_file=None, DATABASE_URL="postgresql+asyncpg://test:test@localhost/test")
        assert s.MODEL_SIZE == "small"
        assert s.DEVICE == "cpu"
        assert s.COMPUTE_TYPE == "int8"

    def test_allowed_origins(self):
        from app.config import Settings

        s = Settings(
            DATABASE_URL="postgresql+asyncpg://test:test@localhost/test",
            ALLOWED_ORIGINS="http://a.com,http://b.com",
        )
        assert s.allowed_origins_list == ["http://a.com", "http://b.com"]


# ---- Optional Gemini Service Tests ----

class TestGeminiService:
    """Test optional Gemini transcription service and Faster-Whisper fallback."""

    def test_numpy_to_wav_bytes(self):
        from app.services.gemini_service import numpy_to_wav_bytes

        audio = np.sin(np.linspace(0, 10, 1600)).astype(np.float32)
        wav_bytes = numpy_to_wav_bytes(audio, 16000)
        assert wav_bytes[:4] == b"RIFF"
        assert len(wav_bytes) > 3200

    @pytest.mark.asyncio
    async def test_gemini_disabled_when_key_empty(self):
        from app.config import Settings
        from app.services import gemini_service

        mock_settings = Settings(_env_file=None, DATABASE_URL="postgresql+asyncpg://t:t@localhost/t", GEMINI_API_KEY="")
        with patch.object(gemini_service, "settings", mock_settings):
            assert not gemini_service.is_gemini_active()
            res = await gemini_service.transcribe_with_gemini(np.ones(1600, dtype=np.float32))
            assert res is None

    @pytest.mark.asyncio
    async def test_gemini_transcription_success(self):
        from unittest.mock import MagicMock
        from app.config import Settings
        from app.services import gemini_service

        mock_settings = Settings(
            _env_file=None,
            DATABASE_URL="postgresql+asyncpg://t:t@localhost/t",
            GEMINI_API_KEY="fake-test-key",
            TRANSCRIPTION_PROVIDER="auto",
        )
        fake_response = MagicMock()
        fake_response.status_code = 200
        fake_response.json.return_value = {
            "candidates": [
                {
                    "content": {
                        "parts": [{"text": '{"text": "नमस्ते, how are you?", "language": "mixed"}'}]
                    }
                }
            ]
        }

        mock_client = AsyncMock()
        mock_client.post.return_value = fake_response
        mock_client.is_closed = False

        with patch.object(gemini_service, "settings", mock_settings), patch(
            "app.services.gemini_service._get_http_client", return_value=mock_client
        ):
            assert gemini_service.is_gemini_active()
            res = await gemini_service.transcribe_with_gemini(np.ones(1600, dtype=np.float32), language="auto")
            assert res is not None
            assert res["text"] == "नमस्ते, how are you?"
            assert res["language"] == "mixed"
            assert res["provider"].startswith("gemini:")

    @pytest.mark.asyncio
    async def test_gemini_error_returns_none_for_fallback(self):
        from unittest.mock import MagicMock
        from app.config import Settings
        from app.services import gemini_service

        mock_settings = Settings(
            _env_file=None,
            DATABASE_URL="postgresql+asyncpg://t:t@localhost/t",
            GEMINI_API_KEY="fake-test-key",
        )
        fake_response = MagicMock()
        fake_response.status_code = 400

        mock_client = AsyncMock()
        mock_client.post.return_value = fake_response
        mock_client.is_closed = False

        with patch.object(gemini_service, "settings", mock_settings), patch(
            "app.services.gemini_service._get_http_client", return_value=mock_client
        ):
            res = await gemini_service.transcribe_with_gemini(np.ones(1600, dtype=np.float32))
            assert res is None

    @pytest.mark.asyncio
    async def test_gemini_model_fallback_on_404(self):
        from unittest.mock import MagicMock
        from app.config import Settings
        from app.services import gemini_service

        mock_settings = Settings(
            _env_file=None,
            DATABASE_URL="postgresql+asyncpg://t:t@localhost/t",
            GEMINI_API_KEY="fake-test-key",
            GEMINI_MODEL="deprecated-model",
        )
        r_404 = MagicMock()
        r_404.status_code = 404
        r_200 = MagicMock()
        r_200.status_code = 200
        r_200.json.return_value = {
            "candidates": [{"content": {"parts": [{"text": '{"text": "Fallback ok", "language": "en"}'}]}}]
        }

        mock_client = AsyncMock()
        mock_client.post.side_effect = [r_404, r_200]
        mock_client.is_closed = False

        with patch.object(gemini_service, "settings", mock_settings), patch(
            "app.services.gemini_service._get_http_client", return_value=mock_client
        ):
            res = await gemini_service.transcribe_with_gemini(np.ones(1600, dtype=np.float32))
            assert res is not None
            assert res["text"] == "Fallback ok"
            assert res["provider"] == "gemini:gemini-3.1-flash-lite"

    @pytest.mark.asyncio
    async def test_gemini_model_fallback_on_timeout(self):
        from unittest.mock import MagicMock
        import httpx
        from app.config import Settings
        from app.services import gemini_service

        mock_settings = Settings(
            _env_file=None,
            DATABASE_URL="postgresql+asyncpg://t:t@localhost/t",
            GEMINI_API_KEY="fake-test-key",
            GEMINI_MODEL="gemini-3.5-flash",
        )
        r_200 = MagicMock()
        r_200.status_code = 200
        r_200.json.return_value = {
            "candidates": [{"content": {"parts": [{"text": '{"text": "Lite ok", "language": "en"}'}]}}]
        }

        mock_client = AsyncMock()
        mock_client.post.side_effect = [httpx.ReadTimeout("timeout"), r_200]
        mock_client.is_closed = False

        with patch.object(gemini_service, "settings", mock_settings), patch(
            "app.services.gemini_service._get_http_client", return_value=mock_client
        ):
            res = await gemini_service.transcribe_with_gemini(np.ones(1600, dtype=np.float32))
            assert res is not None
            assert res["text"] == "Lite ok"
            assert res["provider"] == "gemini:gemini-3.1-flash-lite"

    def test_tamil_and_tanglish_script_inference(self):
        from app.services.gemini_service import _infer_language_from_text, trim_silence

        assert _infer_language_from_text("வணக்கம் நண்பா எப்படி இருக்கீங்க", None) == "ta"
        assert _infer_language_from_text("Hello buddy, வணக்கம் எப்படி இருக்கீங்க", None) == "ta-en"
        assert _infer_language_from_text("Hello buddy", "ta") == "ta"

        padded = np.concatenate([np.zeros(16000), np.ones(8000) * 0.5, np.zeros(16000)]).astype(np.float32)
        trimmed = trim_silence(padded, threshold=0.01, pad_samples=800)
        assert len(trimmed) < len(padded)
        assert len(trimmed) == 8000 + 1600

    @pytest.mark.asyncio
    async def test_gemini_hedging_picks_faster_backup_model(self):
        import asyncio
        from unittest.mock import MagicMock
        from app.config import Settings
        from app.services import gemini_service

        mock_settings = Settings(
            _env_file=None,
            DATABASE_URL="postgresql+asyncpg://t:t@localhost/t",
            GEMINI_API_KEY="fake-test-key",
            GEMINI_MODEL="gemini-3.1-flash-lite",
        )
        r_fast = MagicMock()
        r_fast.status_code = 200
        r_fast.json.return_value = {
            "candidates": [{"content": {"parts": [{"text": '{"text": "Hedged ok", "language": "ta"}'}]}}]
        }

        async def fake_post(url, **kwargs):
            if "gemini-3.1-flash-lite" in url:
                await asyncio.sleep(5.0)
            return r_fast

        mock_client = AsyncMock()
        mock_client.post.side_effect = fake_post
        mock_client.is_closed = False

        with patch.object(gemini_service, "settings", mock_settings), patch.object(
            gemini_service, "_HEDGE_DELAY_S", 0.05
        ), patch("app.services.gemini_service._get_http_client", return_value=mock_client):
            res = await gemini_service.transcribe_with_gemini(np.ones(1600, dtype=np.float32))
            assert res is not None
            assert res["text"] == "Hedged ok"
            assert res["language"] == "ta"
            assert res["provider"] == "gemini:gemini-3.5-flash-lite"


class TestDatabaseUrlNormalization:
    """Ensure Render and Neon postgres:// URLs work seamlessly with asyncpg and Alembic."""

    def test_normalize_async_db_url(self):
        from app.database import normalize_async_db_url

        assert (
            normalize_async_db_url("postgres://u:p@db.render.com:5432/speechflow")
            == "postgresql+asyncpg://u:p@db.render.com:5432/speechflow"
        )
        assert (
            normalize_async_db_url("postgresql://u:p@ep.neon.tech/db?sslmode=require&channel_binding=require")
            == "postgresql+asyncpg://u:p@ep.neon.tech/db?ssl=require"
        )
        assert normalize_async_db_url("sqlite+aiosqlite:///:memory:") == "sqlite+aiosqlite:///:memory:"

    def test_get_sync_database_url(self):
        from app.database import get_sync_database_url

        assert (
            get_sync_database_url(
                "postgres://u:p@db.render.com/speechflow?ssl=require",
                "postgresql://postgres:postgres@localhost:5432/speechflow",
            )
            == "postgresql://u:p@db.render.com/speechflow?sslmode=require"
        )
        assert (
            get_sync_database_url(
                "postgresql+asyncpg://a:b@host/db",
                "postgresql://explicit:pass@custom-host:5432/db",
            )
            == "postgresql://explicit:pass@custom-host:5432/db"
        )
