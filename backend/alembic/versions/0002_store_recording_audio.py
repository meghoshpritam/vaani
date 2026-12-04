"""Store captured recording audio alongside transcripts.

Revision ID: 0002_store_recording_audio
Revises: 0001_create_transcripts
Create Date: 2026-12-05
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0002_store_recording_audio"
down_revision: str | None = "0001_create_transcripts"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("transcripts", sa.Column("audio_pcm", sa.LargeBinary(), nullable=True))


def downgrade() -> None:
    op.drop_column("transcripts", "audio_pcm")
