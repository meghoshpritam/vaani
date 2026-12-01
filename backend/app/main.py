import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from starlette.middleware.base import RequestResponseEndpoint

from app.auth import attach_session_cookie
from app.config import get_settings
from app.database import engine
from app.routers.transcripts import router as transcripts_router
from app.routers.websocket import router as websocket_router
from app.transcription import Transcriber


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    app.state.transcriber = Transcriber(settings)
    app.state.transcription_sessions = asyncio.Semaphore(settings.max_websocket_sessions)
    await app.state.transcriber.load()
    yield
    engine.dispose()


app = FastAPI(title="Speech to Text API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type"],
)
app.include_router(transcripts_router)
app.include_router(websocket_router)


@app.get("/health/live", tags=["health"])
def live() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/health/ready", tags=["health"])
def ready() -> dict[str, str]:
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        raise HTTPException(status_code=503, detail="Database is not ready") from exc
    if app.state.transcriber.model is None:
        raise HTTPException(status_code=503, detail="Transcription model is not ready")
    return {"status": "ready"}


@app.middleware("http")
async def issue_browser_session(request: Request, call_next: RequestResponseEndpoint) -> Response:
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        attach_session_cookie(request, response)
    return response
