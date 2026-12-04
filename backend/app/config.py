from functools import lru_cache

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file="../.env", extra="ignore")

    database_url: str = "sqlite:///./vaani.db"
    session_secret: str = ""
    session_cookie_name: str = "speech_session"
    session_cookie_secure: bool = False
    static_user_id: str = ""
    static_user_password: str = Field(default="", repr=False)
    allowed_origins: list[str] = ["http://localhost:3000"]
    whisper_model: str = "small"
    whisper_device: str = "cpu"
    whisper_compute_type: str = "int8"
    whisper_download_root: str | None = None
    whisper_live_beam_size: int = Field(default=3, ge=1, le=10)
    whisper_final_beam_size: int = Field(default=5, ge=1, le=10)
    audio_sample_rate: int = 16_000
    audio_window_seconds: int = Field(default=20, ge=5, le=60)
    audio_overlap_seconds: float = Field(default=2.0, ge=0.5, le=5.0)
    decode_interval_seconds: float = Field(default=0.75, ge=0.5, le=5.0)
    max_recording_seconds: int = Field(default=300, ge=30, le=900)
    max_websocket_sessions: int = Field(default=3, ge=1, le=32)

    @field_validator("session_secret")
    @classmethod
    def validate_session_secret(cls, value: str) -> str:
        if len(value) < 32:
            raise ValueError("SESSION_SECRET must contain at least 32 characters")
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()
