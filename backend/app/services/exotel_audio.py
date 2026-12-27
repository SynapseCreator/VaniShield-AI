import asyncio
import base64
import wave
from pathlib import Path

PROMPT_PATH = (
    Path(__file__).resolve().parents[1]
    / "assets"
    / "consent_prompt_8khz.wav"
)

SAMPLE_RATE = 8000
BYTES_PER_SAMPLE = 2
FRAME_BYTES = 320  # 20 ms, mono, 16-bit PCM.
OUTBOUND_CHUNK_BYTES = 3200  # Exotel Voicebot minimum documented chunk size.


def inspect_consent_prompt() -> dict:
    """Validate the bundled WAV and return safe metadata (never audio contents)."""
    if not PROMPT_PATH.is_file():
        return {"exists": False, "valid": False, "size_bytes": 0, "duration_seconds": None}

    try:
        with wave.open(str(PROMPT_PATH), "rb") as audio:
            channels = audio.getnchannels()
            sample_width = audio.getsampwidth()
            sample_rate = audio.getframerate()
            frames = audio.getnframes()
            valid = (
                channels == 1
                and sample_width == BYTES_PER_SAMPLE
                and sample_rate == SAMPLE_RATE
                and frames > 0
                and audio.getcomptype() == "NONE"
            )
            return {
                "exists": True,
                "valid": valid,
                "size_bytes": PROMPT_PATH.stat().st_size,
                "channels": channels,
                "sample_width_bytes": sample_width,
                "sample_rate": sample_rate,
                "frames": frames,
                "duration_seconds": round(frames / sample_rate, 2) if sample_rate else None,
                "compression": audio.getcomptype(),
            }
    except (OSError, EOFError, wave.Error) as exc:
        return {
            "exists": True,
            "valid": False,
            "size_bytes": PROMPT_PATH.stat().st_size,
            "error": type(exc).__name__,
        }


def load_consent_prompt() -> bytes:
    details = inspect_consent_prompt()
    if not details.get("valid"):
        raise ValueError(f"Consent WAV is missing or invalid: {details}")

    with wave.open(str(PROMPT_PATH), "rb") as audio:
        pcm = audio.readframes(audio.getnframes())

    # Exotel expects PCM frames aligned to 20 ms boundaries.
    remainder = len(pcm) % FRAME_BYTES
    if remainder:
        pcm += b"\x00" * (FRAME_BYTES - remainder)

    if not pcm:
        raise ValueError("Consent audio is empty.")
    return pcm


async def send_consent_prompt(websocket, stream_sid: str) -> int:
    """Queue the 8 kHz mono PCM prompt on an Exotel bidirectional Voicebot stream."""
    pcm = load_consent_prompt()
    sequence_number = 1
    chunk_number = 1
    timestamp_ms = 0

    for offset in range(0, len(pcm), OUTBOUND_CHUNK_BYTES):
        chunk = pcm[offset:offset + OUTBOUND_CHUNK_BYTES]
        if len(chunk) % FRAME_BYTES:
            chunk += b"\x00" * (FRAME_BYTES - len(chunk) % FRAME_BYTES)

        await websocket.send_text(__import__("json").dumps({
            "event": "media",
            "sequence_number": str(sequence_number),
            "stream_sid": stream_sid,
            "media": {
                "chunk": str(chunk_number),
                "timestamp": str(timestamp_ms),
                "payload": base64.b64encode(chunk).decode("ascii"),
            },
        }))

        sequence_number += 1
        chunk_number += 1
        timestamp_ms += int((len(chunk) / (SAMPLE_RATE * BYTES_PER_SAMPLE)) * 1000)
        # Pace playback at real-time speed: 3,200 bytes = 200 ms at 8 kHz PCM16.
        await asyncio.sleep(len(chunk) / (SAMPLE_RATE * BYTES_PER_SAMPLE))

    await websocket.send_text(__import__("json").dumps({
        "event": "mark",
        "sequence_number": str(sequence_number),
        "stream_sid": stream_sid,
        "mark": {"name": "consent_prompt_finished"},
    }))
    return len(pcm)
