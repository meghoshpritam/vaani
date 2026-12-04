from datetime import UTC, datetime
from uuid import UUID, uuid4

from sqlalchemy import DateTime, LargeBinary, Text, Uuid, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class Transcript(Base):
    __tablename__ = "transcripts"

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    owner_session_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), index=True)
    recording_session_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), unique=True)
    text: Mapped[str] = mapped_column(Text, default="")
    audio_pcm: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        default=lambda: datetime.now(UTC),
    )

    @property
    def audio_available(self) -> bool:
        return self.audio_pcm is not None
