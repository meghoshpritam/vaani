import asyncio
import logging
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

logger = logging.getLogger(__name__)


async def load_transcriber(app: FastAPI) -> None:
    try:
        await app.state.transcriber.load()
    except Exception:
        app.state.transcription_model_error = True
        logger.exception("Could not load the transcription model")


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    app.state.transcriber = Transcriber(settings)
    app.state.transcription_sessions = asyncio.Semaphore(settings.max_websocket_sessions)
    app.state.transcription_model_error = False
    model_task = asyncio.create_task(load_transcriber(app))
    try:
        yield
    finally:
        model_task.cancel()
        await asyncio.gather(model_task, return_exceptions=True)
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
@app.get("/api/health/ready", tags=["health"], include_in_schema=False)
def ready() -> dict[str, str]:
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        raise HTTPException(status_code=503, detail="Database is not ready") from exc
    if app.state.transcriber.model is None:
        detail = (
            "Transcription model failed to load"
            if app.state.transcription_model_error
            else "Transcription model is loading; try again shortly"
        )
        raise HTTPException(status_code=503, detail=detail)
    return {"status": "ready"}


@app.middleware("http")
async def issue_browser_session(request: Request, call_next: RequestResponseEndpoint) -> Response:
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        attach_session_cookie(request, response)
    return response
