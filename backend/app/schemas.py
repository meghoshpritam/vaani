from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class TranscriptUpdate(BaseModel):
    text: str = Field(min_length=1, max_length=100_000)


class TranscriptRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    text: str
    audio_available: bool
    created_at: datetime
    updated_at: datetime
