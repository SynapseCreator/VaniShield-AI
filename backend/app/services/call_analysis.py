
import logging

from app.services.call_storage import get_supabase_client
from app.config import settings
from app.services.audio_transcription import transcribe_audio
from app.services.threat_intelligence import analyse_threat

logger = logging.getLogger(__name__)


async def process_call_recording(
    call_sid: str,
    storage_path: str,
) -> dict:
    """
    Download a saved call recording, transcribe it,
    analyse its transcript, and save the results.
    """

    client = get_supabase_client()

    # 1. Download the WAV recording from private Supabase Storage.
    audio_data = client.storage.from_(
        settings.SUPABASE_BUCKET
    ).download(storage_path)

    if not audio_data:
        raise RuntimeError("Stored call recording is empty.")

    # 2. Transcribe the audio using the existing Groq Whisper service.
    transcription = await transcribe_audio(
        audio_data=audio_data,
        filename="call_recording.wav",
        language=None,
    )

    transcript = transcription["transcript"]

    # 3. Analyse the transcript using the existing threat engine.
    threat_analysis = await analyse_threat(transcript)

    # 4. Store both results against the original call record.
    client.table("calls").update({
        "transcript": transcript,
        "threat_analysis": threat_analysis,
    }).eq(
        "provider_call_id", call_sid
    ).execute()

    logger.info(
        "Call analysis completed | call_sid=%s | threat_level=%s",
        call_sid,
        threat_analysis["threat_level"],
    )

    return {
        "call_sid": call_sid,
        "transcription": transcription,
        "threat_analysis": threat_analysis,
    }
