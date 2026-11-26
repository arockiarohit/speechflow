"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    """Application settings with sensible defaults."""

    # Database
    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/speechflow"
    DATABASE_URL_SYNC: str = "postgresql://postgres:postgres@localhost:5432/speechflow"

    # Security
    SECRET_KEY: str = "change-me-in-production"
    ALLOWED_ORIGINS: str = "http://localhost:5173,http://localhost:3000,http://localhost:80"
    ALLOWED_ORIGIN_REGEX: str = ""

    # AI Model
    MODEL_SIZE: str = "small"
    DEVICE: str = "cpu"
    COMPUTE_TYPE: str = "int8"
    LANGUAGE: str = "auto"

    # Audio processing
    CHUNK_DURATION_S: float = 3.0
    OVERLAP_DURATION_S: float = 0.5
    PARTIAL_INTERVAL_S: float = 0.8
    SAMPLE_RATE: int = 16000
    MAX_AUDIO_CHUNK_BYTES: int = 5 * 1024 * 1024  # 5 MB

    # Optional API keys (not required for core functionality)
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.5-flash"
    TRANSCRIPTION_PROVIDER: str = "auto"  # auto | faster-whisper | gemini
    HUGGINGFACE_TOKEN: str = ""

    # Server
    HOST: str = "0.0.0.0"
    PORT: int = 8000

    @property
    def allowed_origins_list(self) -> list[str]:
        return [o.strip() for o in self.ALLOWED_ORIGINS.split(",") if o.strip()]

    model_config = {
        "env_file": ".env",
        "env_file_encoding": "utf-8",
        "extra": "ignore",
    }


@lru_cache()
def get_settings() -> Settings:
    return Settings()
