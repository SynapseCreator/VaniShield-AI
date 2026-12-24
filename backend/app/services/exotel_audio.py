
import asyncio
import base64
import json
import wave
from pathlib import Path

PROMPT_PATH = (
    Path(__file__).resolve().parents[1]
    / "assets"
    / "consent_prompt_8khz.wav"
)

SAMPLE_RATE = 8000
FRAME_BYTES = 320  # 20 ms, mono, 16-bit PCM


def load_consent_prompt() -> bytes:
    if not PROMPT_PATH.exists():
        raise FileNotFoundError(f"Missing consent audio: {PROMPT_PATH}")

    with wave.open(str(PROMPT_PATH), "rb") as audio:
        if (
            audio.getnchannels() != 1
            or audio.getsampwidth() != 2
            or audio.getframerate() != SAMPLE_RATE
        ):
            raise ValueError("Consent WAV must be 8 kHz, mono, PCM_16.")

        pcm = audio.readframes(audio.getnframes())

    if not pcm:
        raise ValueError("Consent audio is empty.")

    return pcm


async def send_consent_prompt(websocket, stream_sid: str):
    pcm = load_consent_prompt()

    # 100 ms of 8 kHz, mono, 16-bit PCM = 1600 bytes.
    chunk_size = 1600

    for offset in range(0, len(pcm), chunk_size):
        chunk = pcm[offset:offset + chunk_size]

        message = {
            "event": "media",
            "stream_sid": stream_sid,
            "media": {
                "payload": base64.b64encode(chunk).decode("ascii")
            }
        }

        await websocket.send_text(json.dumps(message))
        await asyncio.sleep(0.1)

    await websocket.send_text(json.dumps({
        "event": "mark",
        "stream_sid": stream_sid,
        "mark": {"name": "consent_prompt_finished"}
    }))

    return len(pcm)

