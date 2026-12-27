import asyncio
import base64
import binascii
import json
import logging
import re
import secrets
import time
import uuid

import httpx
from fastapi import APIRouter, Header, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from app.config import settings
from app.services.call_analysis import process_call_recording
from app.services.call_storage import (
    create_call_record,
    finish_call_without_recording,
    mark_consent_prompt_played,
    save_call_recording,
)
from app.services.exotel_audio import inspect_consent_prompt, send_consent_prompt

router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/exotel/status")
async def exotel_configuration_status():
    """Expose configuration presence only; never return secret values."""
    exotel_configured = all((
        settings.EXOTEL_ACCOUNT_SID,
        settings.EXOTEL_API_KEY,
        settings.EXOTEL_API_TOKEN,
        settings.EXOTEL_CALLER_ID,
    ))
    stream_configured = all((
        settings.EXOTEL_STREAM_TOKEN,
        settings.EXOTEL_STREAM_BASE_URL,
    )) and settings.EXOTEL_STREAM_BASE_URL.strip().startswith("wss://")

    return {
        "exotel_configured": bool(exotel_configured),
        "stream_configured": bool(stream_configured),
        "supabase_auth_configured": bool(settings.SUPABASE_URL and settings.SUPABASE_ANON_KEY),
        "call_allowlist_configured": bool(settings.CALL_ALLOWED_USER_IDS.strip()),
    }


@router.get("/exotel/diagnostics")
async def exotel_diagnostics():
    """Safe preview diagnostics: report local WAV validity and config presence only."""
    prompt = inspect_consent_prompt()
    stream_url = settings.EXOTEL_STREAM_BASE_URL.strip()
    return {
        "consent_prompt": prompt,
        "stream_configured": bool(
            settings.EXOTEL_STREAM_TOKEN
            and stream_url.startswith("wss://")
        ),
        "stream_uses_render_preview": "vanishield-ai-pr-1.onrender.com" in stream_url,
        "supabase_storage_configured": bool(
            settings.SUPABASE_URL and settings.SUPABASE_SERVICE_KEY
        ),
        "supabase_bucket_configured": bool(settings.SUPABASE_BUCKET),
    }


@router.websocket("/exotel/stream/{path_token}")
@router.websocket("/exotel/stream")
async def exotel_audio_stream(websocket: WebSocket, path_token: str = ""):
    expected_token = settings.EXOTEL_STREAM_TOKEN
    supplied_token = path_token or websocket.query_params.get("token", "")

    logger.warning(
        "WebSocket auth diagnostic | expected_present=%s | supplied_present=%s | expected_length=%d | supplied_length=%d | via_path=%s",
        bool(expected_token),
        bool(supplied_token),
        len(expected_token),
        len(supplied_token),
        bool(path_token),
    )

    if not expected_token or not secrets.compare_digest(
        expected_token, supplied_token
    ):
        logger.warning("Exotel WebSocket authentication rejected")
        await websocket.close(code=1008)
        return

    logger.warning("Exotel WebSocket authentication accepted")
    await websocket.accept()

    call_sid = None
    stream_sid = None
    sample_rate = 8000
    raw_audio = bytearray()

    call_record_created = False
    consent_prompt_played = False
    consent_granted = False
    consent_declined = False

    try:
        while True:
            message = await websocket.receive_text()

            try:
                event = json.loads(message)
            except json.JSONDecodeError:
                logger.warning("Invalid Exotel JSON event.")
                continue

            event_type = event.get("event")

            if event_type == "connected":
                logger.warning("Exotel stream connected.")

            elif event_type == "start":
                start_data = event.get("start", {})
                call_sid = start_data.get("call_sid") or str(uuid.uuid4())
                stream_sid = event.get("stream_sid")

                media_format = start_data.get("media_format", {})
                sample_rate = int(media_format.get("sample_rate", "8000"))

                # This MVP's prompt is encoded specifically for 8 kHz.
                if sample_rate != 8000:
                    raise ValueError(
                        f"Expected 8000 Hz Exotel stream, got {sample_rate} Hz."
                    )

                if not stream_sid:
                    raise ValueError("Exotel start event did not include stream_sid.")

                logger.warning(
                    "Exotel call start received | call_sid_present=%s | stream_sid_present=%s | sample_rate=%s",
                    bool(call_sid),
                    bool(stream_sid),
                    sample_rate,
                )

                # Never let a database outage prevent the caller hearing the consent prompt.
                try:
                    await asyncio.to_thread(create_call_record, call_sid, start_data)
                    call_record_created = True
                    logger.info("Call metadata row created.")
                except Exception:
                    logger.exception("Could not create call metadata row; continuing audio session.")

                # Send the consent prompt immediately after the stream starts.
                await send_consent_prompt(websocket, stream_sid)
                logger.warning("Consent announcement audio queued for playback.")

            elif event_type == "mark":
                mark_name = event.get("mark", {}).get("name")

                if mark_name == "consent_prompt_finished" and call_sid:
                    consent_prompt_played = True

                    try:
                        await asyncio.to_thread(mark_consent_prompt_played, call_sid)
                    except Exception:
                        # Supabase status updates must not break the live call or DTMF loop.
                        logger.exception("Could not update consent-prompt status in Supabase.")

                    logger.warning("Consent announcement playback confirmed.")

            elif event_type == "dtmf":
                digit = str(event.get("dtmf", {}).get("digit", "")).strip()
                logger.warning(
                    "Exotel DTMF event received | digit=%s | prompt_played=%s",
                    digit if digit in {"1", "2"} else "other",
                    consent_prompt_played,
                )

                if not consent_prompt_played:
                    logger.warning("DTMF ignored before prompt playback.")
                    continue

                if digit == "1" and not consent_declined:
                    consent_granted = True
                    logger.warning("Recording consent received: %s", call_sid)

                elif digit == "2":
                    consent_declined = True
                    consent_granted = False
                    raw_audio.clear()
                    logger.warning("Recording declined: %s", call_sid)

            elif event_type == "media":
                if not consent_granted or consent_declined:
                    continue

                payload = event.get("media", {}).get("payload", "")
                if not payload:
                    continue

                try:
                    decoded = base64.b64decode(payload, validate=True)
                except (binascii.Error, ValueError):
                    logger.warning("Invalid audio frame received.")
                    continue

                raw_audio.extend(decoded)

                max_bytes = sample_rate * 2 * 300
                if len(raw_audio) > max_bytes:
                    logger.warning("Five-minute recording limit reached.")
                    break

            elif event_type == "stop":
                logger.warning("Exotel call ended: %s", call_sid)
                break

    except WebSocketDisconnect:
        logger.warning("Exotel disconnected: %s", call_sid)

    except Exception:
        logger.exception("Exotel stream processing failed.")

    finally:
        if call_record_created and call_sid:
            try:
                if consent_granted and not consent_declined and raw_audio:
                    path = await asyncio.to_thread(
                        save_call_recording,
                        call_sid,
                        bytes(raw_audio),
                        sample_rate,
                    )
                    logger.info("Recording saved: %s", path)

                    # Automatically transcribe and analyse the saved recording.
                    try:
                        result = await process_call_recording(
                            call_sid=call_sid,
                            storage_path=path,
                        )
                        logger.info(
                            "Automatic call analysis completed | call_sid=%s | threat_level=%s",
                            call_sid,
                            result["threat_analysis"]["threat_level"],
                        )
                    except Exception:
                        # Keep the saved recording even if AI processing fails.
                        logger.exception(
                            "Automatic call analysis failed for call: %s",
                            call_sid,
                        )
                else:
                    await asyncio.to_thread(
                        finish_call_without_recording, call_sid
                    )
                    logger.warning(
                        "Call closed without saving audio: %s", call_sid
                    )
            except Exception:
                logger.exception("Call finalization failed: %s", call_sid)


class OutboundCallRequest(BaseModel):
    to_number: str = Field(
        ...,
        description="Destination phone number in international format",
    )


_CALL_ATTEMPTS: dict[str, list[float]] = {}


async def verify_call_user(authorization: str) -> str:
    """Validate a Supabase access token and enforce a server-side caller allowlist."""
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(status_code=401, detail="Sign in to place a call.")

    if not settings.SUPABASE_URL or not settings.SUPABASE_ANON_KEY:
        raise HTTPException(status_code=503, detail="Supabase authentication is not configured.")

    try:
        async with httpx.AsyncClient(timeout=8) as client:
            response = await client.get(
                f"{settings.SUPABASE_URL.rstrip('/')}/auth/v1/user",
                headers={
                    "apikey": settings.SUPABASE_ANON_KEY,
                    "Authorization": f"Bearer {token}",
                },
            )
    except httpx.RequestError as exc:
        logger.warning("Supabase Auth verification unavailable: %s", type(exc).__name__)
        raise HTTPException(status_code=503, detail="Unable to verify sign-in right now.") from exc

    if response.status_code != 200:
        raise HTTPException(status_code=401, detail="Your sign-in session is invalid or expired.")

    try:
        user_id = response.json().get("id", "")
    except (ValueError, AttributeError):
        user_id = ""

    allowed_ids = {item.strip() for item in settings.CALL_ALLOWED_USER_IDS.split(",") if item.strip()}
    if not user_id or user_id not in allowed_ids:
        raise HTTPException(status_code=403, detail="Your account is not authorised to place calls.")

    return user_id


@router.get("/exotel/auth-check")
async def check_call_authorization(
    authorization: str = Header(default="", alias="Authorization"),
):
    """Verify a Supabase session and caller allowlist without initiating a call."""
    user_id = await verify_call_user(authorization)
    return {"authenticated": True, "authorized": True, "user_id": user_id}


def enforce_call_rate_limit(user_id: str) -> None:
    """Basic per-process throttle; use a shared store before scaling to multiple instances."""
    now = time.monotonic()
    recent = [stamp for stamp in _CALL_ATTEMPTS.get(user_id, []) if now - stamp < 600]
    if len(recent) >= 3:
        raise HTTPException(status_code=429, detail="Call limit reached. Try again in a few minutes.")
    recent.append(now)
    _CALL_ATTEMPTS[user_id] = recent


@router.post("/call")
async def initiate_outbound_call(
    request: OutboundCallRequest,
    authorization: str = Header(default="", alias="Authorization"),
):
    # A valid Supabase session AND a server-managed user allowlist are required.
    user_id = await verify_call_user(authorization)
    enforce_call_rate_limit(user_id)

    number = request.to_number.strip()
    if not re.fullmatch(r"\+[1-9]\d{7,14}", number):
        raise HTTPException(status_code=422, detail="Enter a valid international phone number including + and country code.")

    required = [
        settings.EXOTEL_ACCOUNT_SID,
        settings.EXOTEL_API_KEY,
        settings.EXOTEL_API_TOKEN,
        settings.EXOTEL_CALLER_ID,
        settings.EXOTEL_STREAM_TOKEN,
        settings.EXOTEL_STREAM_BASE_URL,
    ]
    if not all(required):
        raise HTTPException(status_code=503, detail="Exotel configuration is incomplete.")

    base_url = settings.EXOTEL_BASE_URL.rstrip("/")
    endpoint = f"{base_url}/v1/Accounts/{settings.EXOTEL_ACCOUNT_SID}/Calls/connect"
    stream_base_url = settings.EXOTEL_STREAM_BASE_URL.strip().rstrip("/")
    if not stream_base_url.startswith("wss://"):
        raise HTTPException(status_code=503, detail="Invalid Exotel WebSocket URL configuration.")

    stream_url = f"{stream_base_url}/{settings.EXOTEL_STREAM_TOKEN}"
    if len(stream_url) > 600:
        raise HTTPException(status_code=503, detail="Exotel StreamUrl exceeds the provider limit.")

    payload = {
        "From": number,
        "CallerId": settings.EXOTEL_CALLER_ID,
        "StreamUrl": stream_url,
        "StreamType": "bidirectional",
        "Record": "false",
        "TimeLimit": "300",
    }

    try:
        async with httpx.AsyncClient(timeout=30) as client:
            response = await client.post(
                endpoint,
                auth=(settings.EXOTEL_API_KEY, settings.EXOTEL_API_TOKEN),
                data=payload,
            )
    except httpx.RequestError as exc:
        logger.warning("Exotel call request failed for authorised user %s: %s", user_id, type(exc).__name__)
        raise HTTPException(status_code=502, detail="Unable to connect to Exotel API.") from exc

    if response.status_code not in (200, 201, 202):
        logger.warning("Exotel rejected outbound call for authorised user %s (status %s)", user_id, response.status_code)
        raise HTTPException(status_code=502, detail="Exotel rejected the call request. Check the server logs and provider dashboard.")

    try:
        provider_data = response.json()
        call_sid = provider_data.get("Call", {}).get("Sid") or provider_data.get("call", {}).get("sid")
    except (ValueError, AttributeError):
        call_sid = None

    logger.info("Outbound call accepted by Exotel for authorised user %s", user_id)
    return {
        "success": True,
        "message": "Outbound call request accepted by Exotel.",
        "call_reference": call_sid,
    }
