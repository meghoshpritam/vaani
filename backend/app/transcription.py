import asyncio
from dataclasses import dataclass
from functools import partial
from typing import Any

import numpy as np

from app.config import Settings


@dataclass(frozen=True)
class DecodedSegment:
    start: float
    end: float
    text: str


@dataclass(frozen=True)
class DecodeResult:
    segments: list[DecodedSegment]
    language: str | None


class Transcriber:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.model: Any | None = None

    async def load(self) -> None:
        await asyncio.to_thread(self._load_sync)

    def _load_sync(self) -> None:
        from faster_whisper import WhisperModel

        self.model = WhisperModel(
            self.settings.whisper_model,
            device=self.settings.whisper_device,
            compute_type=self.settings.whisper_compute_type,
            download_root=self.settings.whisper_download_root,
        )

    async def decode_pcm(self, pcm: bytes, *, final: bool = False) -> DecodeResult:
        beam_size = (
            self.settings.whisper_final_beam_size if final else self.settings.whisper_live_beam_size
        )
        return await asyncio.to_thread(partial(self._decode_pcm_sync, pcm, beam_size))

    def _decode_pcm_sync(self, pcm: bytes, beam_size: int) -> DecodeResult:
        if self.model is None:
            raise RuntimeError("Transcription model is not ready")
        audio = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
        if audio.size == 0:
            return DecodeResult(segments=[], language=None)
        segments, info = self.model.transcribe(
            audio,
            beam_size=beam_size,
            temperature=0.0,
            vad_filter=True,
            condition_on_previous_text=False,
        )
        decoded = [
            DecodedSegment(
                start=float(segment.start), end=float(segment.end), text=segment.text.strip()
            )
            for segment in segments
            if segment.text.strip()
        ]
        return DecodeResult(segments=decoded, language=getattr(info, "language", None))
