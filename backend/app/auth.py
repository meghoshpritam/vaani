import base64
import binascii
import hashlib
import hmac
import time
from dataclasses import dataclass
from uuid import NAMESPACE_URL, UUID, uuid5

from fastapi import HTTPException, Request, Response, WebSocket, status

from app.config import get_settings

SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30


@dataclass(frozen=True)
class SessionIdentity:
    session_id: UUID
    user_id: str

    @property
    def owner_id(self) -> UUID:
        return uuid5(NAMESPACE_URL, f"vaani-user:{self.user_id.casefold()}")


def _signature(payload: str) -> str:
    secret = get_settings().session_secret.encode()
    return hmac.new(secret, payload.encode(), hashlib.sha256).hexdigest()


def _encode_session(identity: SessionIdentity) -> str:
    user = base64.urlsafe_b64encode(identity.user_id.encode()).decode().rstrip("=")
    expires_at = int(time.time()) + SESSION_MAX_AGE_SECONDS
    payload = f"{identity.session_id}.{user}.{expires_at}"
    return f"{payload}.{_signature(payload)}"


def _decode_session(value: str | None) -> SessionIdentity | None:
    if not value:
        return None
    try:
        raw_session_id, encoded_user_id, raw_expires_at, signature = value.split(".", 3)
        session_id = UUID(raw_session_id)
        padding = "=" * (-len(encoded_user_id) % 4)
        user_id = base64.urlsafe_b64decode(encoded_user_id + padding).decode()
        expires_at = int(raw_expires_at)
    except (binascii.Error, ValueError, UnicodeDecodeError):
        return None
    payload = f"{raw_session_id}.{encoded_user_id}.{raw_expires_at}"
    if not hmac.compare_digest(signature, _signature(payload)):
        return None
    if expires_at < time.time() or expires_at > time.time() + SESSION_MAX_AGE_SECONDS + 60:
        return None
    if not user_id:
        return None
    return SessionIdentity(session_id=session_id, user_id=user_id)


def _is_configured_user(user_id: str) -> bool:
    settings = get_settings()
    configured_id = settings.static_user_id.strip().casefold()
    return bool(
        configured_id and settings.static_user_password and user_id.casefold() == configured_id
    )


def identity_from_request(request: Request) -> SessionIdentity | None:
    settings = get_settings()
    identity = _decode_session(request.cookies.get(settings.session_cookie_name))
    if identity and not _is_configured_user(identity.user_id):
        return None
    return identity


def legacy_session_from_request(request: Request) -> UUID | None:
    """Read the signed browser-only cookie used before account login was added."""
    settings = get_settings()
    value = request.cookies.get(settings.session_cookie_name)
    if not value:
        return None
    try:
        raw_session_id, signature = value.rsplit(".", 1)
        session_id = UUID(raw_session_id)
    except ValueError:
        return None
    expected = hmac.new(
        settings.session_secret.encode(), raw_session_id.encode(), hashlib.sha256
    ).hexdigest()
    return session_id if hmac.compare_digest(signature, expected) else None


def require_owner_from_request(request: Request) -> UUID:
    identity = identity_from_request(request)
    if identity is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Please log in to continue",
        )
    return identity.owner_id


def set_session_cookie(response: Response, identity: SessionIdentity) -> None:
    settings = get_settings()
    response.set_cookie(
        key=settings.session_cookie_name,
        value=_encode_session(identity),
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
        max_age=SESSION_MAX_AGE_SECONDS,
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    settings = get_settings()
    response.delete_cookie(
        key=settings.session_cookie_name,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
        path="/",
    )


def session_from_websocket(websocket: WebSocket) -> UUID | None:
    settings = get_settings()
    identity = _decode_session(websocket.cookies.get(settings.session_cookie_name))
    if identity and _is_configured_user(identity.user_id):
        return identity.owner_id
    return None
