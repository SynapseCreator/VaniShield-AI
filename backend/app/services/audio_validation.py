from io import BytesIO

import soundfile as sf


SUPPORTED_FORMATS = {
    ".wav": "WAV",
    ".flac": "FLAC",
    ".ogg": "OGG",
}

MAX_DURATION_SECONDS = 300
MIN_SAMPLE_RATE = 8000
MAX_SAMPLE_RATE = 96000
MAX_CHANNELS = 2


def validate_audio(data: bytes, extension: str) -> dict:
    """
    Validate audio content and decode it in chunks.
    Audio is processed in memory and is not saved permanently.
    """

    expected_format = SUPPORTED_FORMATS.get(extension.lower())

    if not expected_format:
        raise ValueError("Unsupported audio extension.")

    try:
        with sf.SoundFile(BytesIO(data)) as audio:
            actual_format = audio.format.upper()

            if actual_format != expected_format:
                raise ValueError(
                    "The file content does not match its extension."
                )

            if audio.frames <= 0 or audio.samplerate <= 0:
                raise ValueError("The audio file contains no valid audio.")

            duration = audio.frames / audio.samplerate

            if duration > MAX_DURATION_SECONDS:
                raise ValueError(
                    "Audio duration cannot exceed 5 minutes."
                )

            if not MIN_SAMPLE_RATE <= audio.samplerate <= MAX_SAMPLE_RATE:
                raise ValueError("Unsupported audio sample rate.")

            if not 1 <= audio.channels <= MAX_CHANNELS:
                raise ValueError(
                    "Audio must contain one or two channels."
                )

            # Decode in small chunks to verify the audio data.
            while True:
                chunk = audio.read(
                    frames=65536,
                    dtype="float32",
                    always_2d=True
                )

                if len(chunk) == 0:
                    break

    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(
            "Invalid, corrupted or unsupported audio file."
        ) from exc

    return {
        "format": actual_format,
        "duration_seconds": round(duration, 2),
        "sample_rate": audio.samplerate,
        "channels": audio.channels,
    }