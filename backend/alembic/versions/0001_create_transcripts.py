"""Create transcripts table.

Revision ID: 0001_create_transcripts
Revises:
Create Date: 2026-12-01
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0001_create_transcripts"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "transcripts",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("owner_session_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("recording_session_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("recording_session_id"),
    )
    op.create_index("ix_transcripts_owner_session_id", "transcripts", ["owner_session_id"])


def downgrade() -> None:
    op.drop_index("ix_transcripts_owner_session_id", table_name="transcripts")
    op.drop_table("transcripts")
