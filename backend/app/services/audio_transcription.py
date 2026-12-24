
import httpx

from app.config import settings


GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
STT_MODEL = "whisper-large-v3-turbo"


async def transcribe_audio(
    audio_data: bytes,
    filename: str,
    language: str | None = None,
) -> dict:

    if not settings.GROQ_API_KEY:
        raise RuntimeError("Groq API key is not configured.")

    headers = {
        "Authorization": f"Bearer {settings.GROQ_API_KEY}"
    }

    data = {
        "model": STT_MODEL,
        "response_format": "verbose_json",
        "temperature": "0",
    }

    if language:
        data["language"] = language

    files = {
        "file": (
            filename,
            audio_data,
            "application/octet-stream"
        )
    }

    timeout = httpx.Timeout(90.0, connect=15.0)

    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            response = await client.post(
                GROQ_URL,
                headers=headers,
                data=data,
                files=files
            )

        if response.status_code == 401:
            raise RuntimeError("Groq API authentication failed.")

        if response.status_code == 429:
            raise RuntimeError("Groq API rate limit reached.")

        if response.is_error:
            raise RuntimeError(
                f"Groq transcription failed (HTTP {response.status_code})."
            )

        result = response.json()
        transcript = result.get("text", "").strip()

        if not transcript:
            raise RuntimeError(
                "No speech could be transcribed from this audio."
            )

        return {
            "transcript": transcript,
            "detected_language": result.get("language"),
            "duration_seconds": result.get("duration"),
            "model": STT_MODEL
        }

    except httpx.RequestError as exc:
        raise RuntimeError(
            "Could not connect to the Groq transcription service."
        ) from exc
