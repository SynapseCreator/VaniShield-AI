from pathlib import PurePath

from fastapi import (
    APIRouter,
    File,
    Form,
    HTTPException,
    UploadFile,
)

from app.config import settings
from app.schemas.audio import (
    AudioUploadResponse,
    AudioTranscriptionResponse,
)
from app.schemas.threat_intelligence import (
    ThreatAnalysisRequest,
    ThreatAnalysisResponse,
)
from app.services.audio_validation import (
    SUPPORTED_FORMATS,
    validate_audio,
)
from app.services.audio_transcription import transcribe_audio
from app.services.threat_intelligence import analyse_threat


router = APIRouter()


async def read_and_validate_audio(file: UploadFile):
    max_size = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024

    filename = PurePath(file.filename or "").name
    extension = PurePath(filename).suffix.lower()

    if not filename:
        raise HTTPException(400, "A filename is required.")

    if extension not in SUPPORTED_FORMATS:
        raise HTTPException(
            415,
            "Unsupported format. Upload WAV, FLAC or OGG."
        )

    audio_data = bytearray()

    while True:
        chunk = await file.read(1024 * 1024)

        if not chunk:
            break

        audio_data.extend(chunk)

        if len(audio_data) > max_size:
            raise HTTPException(
                413,
                f"File exceeds the {settings.MAX_UPLOAD_SIZE_MB} MB limit."
            )

    if not audio_data:
        raise HTTPException(400, "The uploaded file is empty.")

    try:
        metadata = validate_audio(bytes(audio_data), extension)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    return filename, bytes(audio_data), metadata


@router.get("/health")
async def health_check():
    return {
        "status": "healthy",
        "application": "VaniShield AI",
        "message": "Backend is running successfully."
    }


@router.post(
    "/audio/upload",
    response_model=AudioUploadResponse,
)
async def upload_audio(file: UploadFile = File(...)):

    try:
        filename, audio_data, metadata = (
            await read_and_validate_audio(file)
        )

        return AudioUploadResponse(
            status="uploaded",
            filename=filename,
            format=metadata["format"],
            duration_seconds=metadata["duration_seconds"],
            sample_rate=metadata["sample_rate"],
            channels=metadata["channels"],
            size_bytes=len(audio_data),
            message="Audio validated successfully. Ready for analysis."
        )

    finally:
        await file.close()


@router.post(
    "/audio/transcribe",
    response_model=AudioTranscriptionResponse,
)
async def transcribe_uploaded_audio(
    file: UploadFile = File(...),
    language: str | None = Form(default=None),
):

    try:
        if language == "":
            language = None

        if language not in (None, "en", "hi"):
            raise HTTPException(
                422,
                "Language must be 'en', 'hi', or omitted for automatic detection."
            )

        filename, audio_data, _ = await read_and_validate_audio(file)

        try:
            result = await transcribe_audio(
                audio_data=audio_data,
                filename=filename,
                language=language
            )
        except RuntimeError as exc:
            raise HTTPException(502, str(exc)) from exc

        return AudioTranscriptionResponse(
            status="transcribed",
            filename=filename,
            transcript=result["transcript"],
            detected_language=result["detected_language"],
            duration_seconds=result["duration_seconds"],
            model=result["model"],
            message="Audio transcription completed successfully."
        )

    finally:
        await file.close()


@router.post(
    "/threat-intelligence/analyze",
    response_model=ThreatAnalysisResponse,
)
async def analyze_threat_transcript(
    request: ThreatAnalysisRequest,
):
    try:
        result = await analyse_threat(request.transcript)
        return ThreatAnalysisResponse(**result)
    except RuntimeError as exc:
        raise HTTPException(
            status_code=502,
            detail=str(exc)
        ) from exc
