import hmac
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.auth import (
    SessionIdentity,
    clear_session_cookie,
    identity_from_request,
    legacy_session_from_request,
    set_session_cookie,
)
from app.config import get_settings
from app.database import get_db
from app.models import Transcript
from app.schemas import AuthStatus, LoginRequest

router = APIRouter(prefix="/api/auth", tags=["authentication"])


@router.get("/me", response_model=AuthStatus)
def current_user(request: Request) -> AuthStatus:
    identity = identity_from_request(request)
    return AuthStatus(
        authenticated=identity is not None,
        user_id=identity.user_id if identity else None,
    )


@router.post("/login", response_model=AuthStatus)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Annotated[Session, Depends(get_db)],
) -> AuthStatus:
    users = get_settings().static_users
    if not users:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="No login users are configured. Add STATIC_USERS_JSON to the environment.",
        )

    user_id = payload.user_id.strip().casefold()
    expected_password = users.get(user_id)
    if expected_password is None:
        hmac.compare_digest(payload.password.encode(), get_settings().session_secret.encode())
        valid = False
    else:
        valid = hmac.compare_digest(expected_password.encode(), payload.password.encode())
    if not valid:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid user ID or password",
        )

    identity = SessionIdentity(session_id=uuid4(), user_id=user_id)
    legacy_owner_id = legacy_session_from_request(request)
    if legacy_owner_id:
        db.execute(
            update(Transcript)
            .where(Transcript.owner_session_id == legacy_owner_id)
            .values(owner_session_id=identity.owner_id)
        )
        db.commit()
    set_session_cookie(response, identity)
    return AuthStatus(authenticated=True, user_id=user_id)


@router.post("/logout", response_model=AuthStatus)
def logout(response: Response) -> AuthStatus:
    clear_session_cookie(response)
    return AuthStatus(authenticated=False)
