import hashlib
import hmac
import secrets
from uuid import UUID, uuid4

from fastapi import Request, Response, WebSocket

from app.config import get_settings


def _signature(session_id: UUID) -> str:
    secret = get_settings().session_secret.encode()
    return hmac.new(secret, str(session_id).encode(), hashlib.sha256).hexdigest()


def _encode_session(session_id: UUID) -> str:
    return f"{session_id}.{_signature(session_id)}"


def _decode_session(value: str | None) -> UUID | None:
    if not value:
        return None
    try:
        raw_id, signature = value.rsplit(".", 1)
        session_id = UUID(raw_id)
    except (ValueError, AttributeError):
        return None
    if not secrets.compare_digest(signature, _signature(session_id)):
        return None
    return session_id


def session_from_request(request: Request) -> UUID:
    settings = get_settings()
    raw_cookie = request.cookies.get(settings.session_cookie_name)
    session_id = _decode_session(raw_cookie)
    if session_id is None:
        session_id = uuid4()
        request.state.new_session_cookie = _encode_session(session_id)
    return session_id


def attach_session_cookie(request: Request, response: Response) -> None:
    token = getattr(request.state, "new_session_cookie", None)
    if token:
        settings = get_settings()
        response.set_cookie(
            key=settings.session_cookie_name,
            value=token,
            httponly=True,
            secure=settings.session_cookie_secure,
            samesite="lax",
            max_age=60 * 60 * 24 * 30,
            path="/",
        )


def session_from_websocket(websocket: WebSocket) -> UUID | None:
    settings = get_settings()
    return _decode_session(websocket.cookies.get(settings.session_cookie_name))
