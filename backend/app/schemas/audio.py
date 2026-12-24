from pydantic import BaseModel


class AudioUploadResponse(BaseModel):
    status: str
    filename: str
    format: str
    duration_seconds: float
    sample_rate: int
    channels: int
    size_bytes: int
    message: str


class AudioTranscriptionResponse(BaseModel):
    status: str
    filename: str
    transcript: str
    detected_language: str | None
    duration_seconds: float | None
    model: str
    message: str