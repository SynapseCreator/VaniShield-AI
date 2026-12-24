from datetime import datetime, timezone
from io import BytesIO
from pathlib import PurePosixPath
import wave

from supabase import create_client

from app.config import settings


def get_supabase_client():
    if not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_KEY:
        raise RuntimeError("Supabase credentials are not configured.")

    return create_client(
        settings.SUPABASE_URL,
        settings.SUPABASE_SERVICE_KEY
    )


def last_four(number: str | None) -> str | None:
    if not number:
        return None

    digits = "".join(ch for ch in number if ch.isdigit())
    return digits[-4:] if digits else None


def create_call_record(call_sid: str, start_data: dict):
    client = get_supabase_client()

    client.table("calls").insert({
        "provider": "exotel",
        "provider_call_id": call_sid,
        "direction": "outbound",
        "caller_number_last4": last_four(start_data.get("from")),
        "recipient_number_last4": last_four(start_data.get("to")),
        "call_status": "in_progress",
        "started_at": datetime.now(timezone.utc).isoformat(),
        "consent_prompt_played": False,
        "consent_confirmed": False
    }).execute()


def finish_call_without_recording(call_sid: str):
    client = get_supabase_client()

    client.table("calls").update({
        "call_status": "completed",
        "ended_at": datetime.now(timezone.utc).isoformat()
    }).eq("provider_call_id", call_sid).execute()


def save_call_recording(
    call_sid: str,
    raw_pcm: bytes,
    sample_rate: int
):
    if not raw_pcm:
        raise ValueError("No audio data was received.")

    # Convert raw PCM audio into a WAV file in memory.
    wav_buffer = BytesIO()

    with wave.open(wav_buffer, "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(sample_rate)
        wav_file.writeframes(raw_pcm)

    wav_data = wav_buffer.getvalue()

    now = datetime.now(timezone.utc)
    safe_call_sid = "".join(
        c for c in call_sid if c.isalnum() or c in "-_"
    )

    storage_path = str(
        PurePosixPath(
            str(now.year),
            f"{now.month:02d}",
            f"{now.day:02d}",
            f"{safe_call_sid}.wav"
        )
    )

    client = get_supabase_client()

    client.storage.from_(settings.SUPABASE_BUCKET).upload(
        storage_path,
        wav_data,
        file_options={
            "content-type": "audio/wav",
            "upsert": "true"
        }
    )

    duration = len(raw_pcm) / (sample_rate * 2)

    client.table("calls").update({
        "call_status": "completed",
        "ended_at": now.isoformat(),
        "duration_seconds": round(duration),
        "recording_storage_path": storage_path,
        "recording_mime_type": "audio/wav",
        "recording_size_bytes": len(wav_data),
        "consent_prompt_played": True,
        "consent_confirmed": True
    }).eq("provider_call_id", call_sid).execute()

    return storage_path


def mark_consent_prompt_played(call_sid: str):
    client = get_supabase_client()

    client.table("calls").update({
        "consent_prompt_played": True
    }).eq("provider_call_id", call_sid).execute()
