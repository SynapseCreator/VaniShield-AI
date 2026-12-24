
from typing import Literal

from pydantic import BaseModel, Field


ThreatCategory = Literal[
    "family_impersonation",
    "friend_impersonation",
    "executive_impersonation",
    "authority_impersonation",
    "identity_manipulation",
    "emotional_manipulation",
    "urgent_financial_demand",
    "secrecy_pressure",
    "otp_or_credential_request",
    "remote_access_manipulation",
    "call_forwarding_manipulation",
    "suspicious_link_instruction",
    "suspicious_payment_instruction",
    "personal_information_request",
    "other"
]


class ThreatAnalysisRequest(BaseModel):
    transcript: str = Field(
        min_length=3,
        max_length=12000,
        description="Transcript obtained from the audio recording."
    )


class ThreatIndicator(BaseModel):
    category: ThreatCategory

    evidence: str = Field(
        description="Exact quotation from the supplied transcript."
    )

    explanation: str

    severity: Literal["low", "medium", "high"]


class ThreatAnalysisResponse(BaseModel):
    status: Literal["completed"]

    threat_level: Literal[
        "low",
        "moderate",
        "high",
        "unclear"
    ]

    summary: str

    indicators: list[ThreatIndicator]

    recommendations: list[str]

    disclaimer: str

    model: str
