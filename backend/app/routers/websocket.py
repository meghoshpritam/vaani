import asyncio
import json
import logging
import time
from collections import deque
from uuid import UUID

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from app.auth import session_from_websocket
from app.config import get_settings
from app.database import SessionLocal
from app.models import Transcript
from app.transcription import DecodeResult, Transcriber

router = APIRouter()
logger = logging.getLogger(__name__)


def _clean_join(parts: list[str]) -> str:
    return " ".join(part.strip() for part in parts if part.strip()).strip()


def _remove_confirmed_overlap(confirmed_text: str, text: str) -> str:
    old_words = confirmed_text.split()
    new_words = text.split()
    old_normalized = [
        "".join(char for char in word.casefold() if char.isalnum()) for word in old_words
    ]
    new_normalized = [
        "".join(char for char in word.casefold() if char.isalnum()) for word in new_words
    ]
    maximum = min(len(old_words), len(new_words))
    for overlap in range(maximum, 0, -1):
        if old_normalized[-overlap:] == new_normalized[:overlap]:
            return " ".join(new_words[overlap:])
    return text


def _merge_confirmed(
    result: DecodeResult,
    buffer_start: float,
    now_audio_time: float,
    confirmed: list[str],
    last_confirmed_end: float,
    final: bool = False,
) -> tuple[list[str], float, str]:
    partial: list[str] = []
    latest_end = last_confirmed_end
    stable_before = (
        now_audio_time if final else now_audio_time - get_settings().audio_overlap_seconds
    )
    for segment in result.segments:
        start = buffer_start + segment.start
        end = buffer_start + segment.end
        if end <= last_confirmed_end + 0.05:
            continue
        if end <= stable_before:
            overlap = segment.text
            if start < last_confirmed_end:
                overlap = _remove_confirmed_overlap(_clean_join(confirmed), segment.text)
            if overlap:
                confirmed.append(overlap)
            latest_end = max(latest_end, end)
        else:
            overlap = segment.text
            if start < last_confirmed_end:
                overlap = _remove_confirmed_overlap(
                    _clean_join([*confirmed, *partial]), segment.text
                )
            if overlap:
                partial.append(overlap)
    return confirmed, latest_end, _clean_join(partial)


def _save_transcript(owner_id: UUID, recording_id: UUID, text: str, audio_pcm: bytes) -> Transcript:
    with SessionLocal() as db:
        transcript = db.scalar(
            select(Transcript).where(Transcript.recording_session_id == recording_id)
        )
        if transcript is not None:
            if transcript.owner_session_id != owner_id:
                raise ValueError("Recording session belongs to another browser session")
            transcript.text = text
            transcript.audio_pcm = audio_pcm
        else:
            transcript = Transcript(
                owner_session_id=owner_id,
                recording_session_id=recording_id,
                text=text,
                audio_pcm=audio_pcm,
            )
            db.add(transcript)
        db.commit()
        db.refresh(transcript)
        return transcript


@router.websocket("/ws/transcribe")
async def transcribe_socket(websocket: WebSocket) -> None:
    settings = get_settings()
    origin = websocket.headers.get("origin")
    if origin and origin.rstrip("/") not in {item.rstrip("/") for item in settings.allowed_origins}:
        await websocket.close(code=4403, reason="Origin is not allowed")
        return

    owner_id = session_from_websocket(websocket)
    if owner_id is None:
        await websocket.close(code=4401, reason="A signed-in user is required")
        return

    transcriber: Transcriber = websocket.app.state.transcriber
    if transcriber.model is None:
        await websocket.accept()
        await websocket.send_json(
            {
                "type": "error",
                "message": "The transcription model is still loading. Please try again shortly.",
            }
        )
        await websocket.close(code=1013)
        return

    semaphore: asyncio.Semaphore = websocket.app.state.transcription_sessions
    try:
        await asyncio.wait_for(semaphore.acquire(), timeout=1.0)
    except TimeoutError:
        await websocket.close(code=4429, reason="Transcription capacity is full")
        return

    await websocket.accept()
    pcm_frames: deque[bytes] = deque()
    full_recording = bytearray()
    buffered_bytes = 0
    total_samples = 0
    recording_id: UUID | None = None
    recording_started_at: float | None = None
    connected_at = time.monotonic()
    last_decode_started = 0.0
    decode_task: asyncio.Task[DecodeResult] | None = None
    decode_window_start = 0.0
    decode_window_end = 0.0
    confirmed: list[str] = []
    last_confirmed_end = 0.0
    partial = ""

    def snapshot() -> tuple[bytes, float, float]:
        audio = b"".join(pcm_frames)
        duration = total_samples / settings.audio_sample_rate
        return audio, max(0.0, duration - len(audio) / (2 * settings.audio_sample_rate)), duration

    async def send_transcript(result: DecodeResult, buffer_start: float, audio_time: float) -> None:
        nonlocal confirmed, last_confirmed_end, partial
        confirmed, last_confirmed_end, partial = _merge_confirmed(
            result, buffer_start, audio_time, confirmed, last_confirmed_end
        )
        await websocket.send_json(
            {
                "type": "transcript",
                "confirmed": _clean_join(confirmed),
                "partial": partial,
                "language": result.language,
            }
        )

    try:
        await websocket.send_json({"type": "ready", "sample_rate": settings.audio_sample_rate})
        while True:
            try:
                message = await asyncio.wait_for(websocket.receive(), timeout=0.1)
            except TimeoutError:
                message = None

            if decode_task is not None and decode_task.done():
                result = decode_task.result()
                decode_task = None
                await send_transcript(result, decode_window_start, decode_window_end)

            if message is None:
                now = time.monotonic()
                if recording_started_at is None and now - connected_at > 30:
                    await websocket.send_json(
                        {"type": "error", "message": "Start command timed out"}
                    )
                    break
                if (
                    recording_started_at is not None
                    and now - recording_started_at >= settings.max_recording_seconds
                ):
                    await websocket.send_json(
                        {"type": "error", "message": "Recording duration limit reached"}
                    )
                    break
                if (
                    recording_started_at is not None
                    and pcm_frames
                    and decode_task is None
                    and time.monotonic() - last_decode_started >= settings.decode_interval_seconds
                ):
                    pcm, decode_window_start, decode_window_end = snapshot()
                    await websocket.send_json({"type": "processing"})
                    decode_task = asyncio.create_task(transcriber.decode_pcm(pcm))
                    last_decode_started = time.monotonic()
                continue

            if message.get("type") == "websocket.disconnect":
                break
            text_data = message.get("text")
            if text_data is not None:
                try:
                    command = json.loads(text_data)
                except json.JSONDecodeError:
                    await websocket.send_json({"type": "error", "message": "Invalid command"})
                    continue
                if not isinstance(command, dict):
                    await websocket.send_json({"type": "error", "message": "Invalid command"})
                    continue
                if command.get("type") == "start":
                    if recording_started_at is not None:
                        await websocket.send_json(
                            {"type": "error", "message": "Recording already started"}
                        )
                        continue
                    try:
                        recording_id = UUID(command["recording_session_id"])
                    except (KeyError, ValueError, TypeError):
                        await websocket.send_json(
                            {"type": "error", "message": "A valid recording_session_id is required"}
                        )
                        continue
                    recording_started_at = time.monotonic()
                    last_decode_started = recording_started_at
                    await websocket.send_json(
                        {"type": "started", "recording_session_id": str(recording_id)}
                    )
                    continue
                if command.get("type") == "stop":
                    if recording_started_at is None or recording_id is None:
                        await websocket.send_json(
                            {"type": "error", "message": "Recording has not started"}
                        )
                        continue
                    if decode_task is not None:
                        result = await decode_task
                        await send_transcript(result, decode_window_start, decode_window_end)
                        decode_task = None
                    await websocket.send_json({"type": "processing", "final": True})
                    final_result = await transcriber.decode_pcm(bytes(full_recording), final=True)
                    final_text = _clean_join([segment.text for segment in final_result.segments])
                    await websocket.send_json(
                        {
                            "type": "transcript",
                            "confirmed": final_text,
                            "partial": "",
                            "language": final_result.language,
                        }
                    )
                    try:
                        saved = await asyncio.to_thread(
                            _save_transcript,
                            owner_id,
                            recording_id,
                            final_text,
                            bytes(full_recording),
                        )
                    except Exception:
                        logger.exception("Could not save transcript")
                        await websocket.send_json(
                            {
                                "type": "save_error",
                                "message": "Could not save transcript",
                                "retryable": True,
                            }
                        )
                        continue
                    await websocket.send_json(
                        {
                            "type": "saved",
                            "id": str(saved.id),
                            "recording_session_id": str(recording_id),
                            "text": saved.text,
                            "created_at": saved.created_at.isoformat(),
                        }
                    )
                    break
                await websocket.send_json({"type": "error", "message": "Unknown command"})
                continue

            binary_data = message.get("bytes")
            if binary_data is None:
                continue
            if recording_started_at is None:
                await websocket.send_json({"type": "error", "message": "Send start before audio"})
                continue
            if time.monotonic() - recording_started_at >= settings.max_recording_seconds:
                await websocket.send_json(
                    {"type": "error", "message": "Recording duration limit reached"}
                )
                break
            if len(binary_data) % 2 != 0:
                await websocket.send_json({"type": "error", "message": "Audio must be 16-bit PCM"})
                continue
            if len(binary_data) > 64 * 1024:
                await websocket.send_json(
                    {"type": "error", "message": "Audio frame exceeds 64 KiB"}
                )
                continue
            pcm_frames.append(binary_data)
            full_recording.extend(binary_data)
            buffered_bytes += len(binary_data)
            total_samples += len(binary_data) // 2
            window_bytes = settings.audio_window_seconds * settings.audio_sample_rate * 2
            while buffered_bytes > window_bytes and pcm_frames:
                removed = pcm_frames.popleft()
                buffered_bytes -= len(removed)
            if (
                decode_task is None
                and time.monotonic() - last_decode_started >= settings.decode_interval_seconds
            ):
                pcm, decode_window_start, decode_window_end = snapshot()
                await websocket.send_json({"type": "processing"})
                decode_task = asyncio.create_task(transcriber.decode_pcm(pcm))
                last_decode_started = time.monotonic()
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.exception("WebSocket transcription session failed")
        if websocket.client_state.name == "CONNECTED":
            await websocket.send_json({"type": "error", "message": "Transcription session failed"})
    finally:
        if decode_task is not None:
            await asyncio.gather(decode_task, return_exceptions=True)
        semaphore.release()
