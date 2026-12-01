from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import session_from_request
from app.database import get_db
from app.models import Transcript
from app.schemas import TranscriptRead, TranscriptUpdate

router = APIRouter(prefix="/api/transcripts", tags=["transcripts"])


def _owned_transcript(db: Session, transcript_id: UUID, owner_id: UUID) -> Transcript:
    transcript = db.scalar(
        select(Transcript).where(
            Transcript.id == transcript_id,
            Transcript.owner_session_id == owner_id,
        )
    )
    if transcript is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transcript not found")
    return transcript


@router.get("", response_model=list[TranscriptRead])
def list_transcripts(request: Request, db: Annotated[Session, Depends(get_db)]) -> list[Transcript]:
    owner_id = session_from_request(request)
    return list(
        db.scalars(
            select(Transcript)
            .where(Transcript.owner_session_id == owner_id)
            .order_by(Transcript.created_at.desc())
        ).all()
    )


@router.get("/{transcript_id}", response_model=TranscriptRead)
def get_transcript(
    transcript_id: UUID,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
) -> Transcript:
    owner_id = session_from_request(request)
    return _owned_transcript(db, transcript_id, owner_id)


@router.patch("/{transcript_id}", response_model=TranscriptRead)
def update_transcript(
    transcript_id: UUID,
    payload: TranscriptUpdate,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
) -> Transcript:
    owner_id = session_from_request(request)
    transcript = _owned_transcript(db, transcript_id, owner_id)
    transcript.text = payload.text.strip()
    db.commit()
    db.refresh(transcript)
    return transcript


@router.delete("/{transcript_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_transcript(
    transcript_id: UUID,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
) -> Response:
    owner_id = session_from_request(request)
    transcript = _owned_transcript(db, transcript_id, owner_id)
    db.delete(transcript)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
