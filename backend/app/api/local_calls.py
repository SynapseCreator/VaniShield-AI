import asyncio
import base64
import json
import logging
import secrets
import time
import uuid
from typing import Any

import httpx
from fastapi import APIRouter, Header, HTTPException, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from app.config import settings
from app.services.audio_transcription import transcribe_audio
from app.services.threat_intelligence import analyse_threat

log = logging.getLogger(__name__)
router = APIRouter(prefix="/call", tags=["Local browser calling"])
connected_users: dict[str, dict[str, Any]] = {}
pending_calls: dict[str, dict[str, Any]] = {}
active_calls: dict[str, dict[str, Any]] = {}
monitoring_enabled = False
WINDOW_SECONDS = 12
MAX_SIGNAL_BYTES = 256_000


def _match(value: str, expected: str) -> bool:
    return bool(expected) and secrets.compare_digest(value.encode(), expected.encode())


def _admin(value: str) -> bool:
    return _match(value, settings.LOCAL_CALL_ADMIN_CODE)


async def _send(peer: dict, payload: dict) -> None:
    await peer["ws"].send_json(payload)


async def _notify_call(call: dict, payload: dict) -> None:
    for uid in (call.get("caller"), call.get("callee")):
        peer = connected_users.get(uid)
        if peer:
            try:
                await _send(peer, payload)
            except Exception:
                pass


async def _supabase_request(method: str, path: str, *, content=None, headers=None):
    if not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_KEY:
        raise RuntimeError("Supabase server configuration is missing.")
    base = settings.SUPABASE_URL.rstrip("/")
    h = {
        "apikey": settings.SUPABASE_SERVICE_KEY,
        "Authorization": f"Bearer {settings.SUPABASE_SERVICE_KEY}",
    }
    if headers:
        h.update(headers)
    async with httpx.AsyncClient(timeout=60) as client:
        response = await client.request(method, base + path, headers=h, content=content)
    if response.is_error:
        raise RuntimeError(f"Supabase request failed ({response.status_code}).")
    return response


async def _create_call_record(call: dict) -> str:
    row = {
        "provider": "local_webrtc",
        "provider_call_id": call["id"],
        "direction": "inbound",
        "call_status": "in_progress",
        "started_at": call["started_at"],
        "consent_prompt_played": True,
        "consent_confirmed": True,
    }
    response = await _supabase_request(
        "POST", "/rest/v1/calls",
        content=json.dumps(row),
        headers={"Content-Type": "application/json", "Prefer": "return=representation"},
    )
    data = response.json()
    if not data:
        raise RuntimeError("Supabase did not return a call record.")
    return data[0]["id"]


async def _save_call(call: dict, *, completed: bool = False) -> None:
    if not call.get("db_id"):
        return
    patch = {
        "transcript": "\n".join(call.get("transcript_parts", [])),
        "threat_analysis": call.get("final_report") or {"windows": call.get("reports", [])},
        "call_status": "completed" if completed else "in_progress",
        "ended_at": call.get("ended_at"),
        "duration_seconds": max(0, int((call.get("ended_epoch") or time.time()) - call["started_epoch"])),
    }
    await _supabase_request(
        "PATCH", f"/rest/v1/calls?id=eq.{call['db_id']}",
        content=json.dumps(patch),
        headers={"Content-Type": "application/json", "Prefer": "return=minimal"},
    )


async def _upload_recording(call: dict, audio: bytes, mime: str) -> None:
    if not audio or not call.get("db_id"):
        raise RuntimeError("Recording or call record is missing.")
    path = f"{call['db_id']}/{call['id']}.webm"
    bucket = settings.SUPABASE_BUCKET or "call-recordings"
    await _supabase_request(
        "POST", f"/storage/v1/object/{bucket}/{path}",
        content=audio,
        headers={"Content-Type": mime or "audio/webm", "x-upsert": "true"},
    )
    await _supabase_request(
        "PATCH", f"/rest/v1/calls?id=eq.{call['db_id']}",
        content=json.dumps({
            "recording_storage_path": path,
            "recording_mime_type": mime or "audio/webm",
            "recording_size_bytes": len(audio),
        }),
        headers={"Content-Type": "application/json", "Prefer": "return=minimal"},
    )


@router.get("/local/status")
async def local_status():
    return {
        "mode": "browser-webrtc",
        "transport": "peer-to-peer-webrtc",
        "monitoring_enabled": monitoring_enabled,
        "access_code_configured": bool(settings.LOCAL_CALL_ACCESS_CODE),
        "admin_code_configured": bool(settings.LOCAL_CALL_ADMIN_CODE),
        "supabase_configured": bool(settings.SUPABASE_URL and settings.SUPABASE_SERVICE_KEY),
        "online_users": [
            {"user_id": p["user_id"], "name": p["name"], "is_admin": p["is_admin"]}
            for p in connected_users.values()
        ],
    }


class DialRequest(BaseModel):
    target_user_id: str = Field(min_length=1, max_length=80)
    caller_name: str = Field(default="VaniShield user", max_length=80)


class MonitoringRequest(BaseModel):
    enabled: bool


@router.put("/monitoring")
async def set_monitoring(req: MonitoringRequest, x_call_admin_code: str = Header(default="", alias="X-Call-Admin-Code")):
    global monitoring_enabled
    if not _admin(x_call_admin_code):
        raise HTTPException(403, "Admin access required.")
    monitoring_enabled = req.enabled
    for call in active_calls.values():
        call["monitoring_enabled"] = monitoring_enabled
        await _notify_call(call, {"type": "monitoring_changed", "enabled": monitoring_enabled})
    return {"monitoring_enabled": monitoring_enabled}


@router.post("/outbound")
async def outbound(req: DialRequest, x_call_admin_code: str = Header(default="", alias="X-Call-Admin-Code")):
    if not _admin(x_call_admin_code):
        raise HTTPException(403, "Admin access required.")
    target = connected_users.get(req.target_user_id)
    if not target:
        raise HTTPException(404, "User is not online.")
    caller = next((p for p in connected_users.values() if p["is_admin"]), None)
    if not caller:
        raise HTTPException(409, "Connect the admin browser before placing a call.")
    cid = secrets.token_urlsafe(18)
    pending_calls[cid] = {
        "id": cid, "caller": caller["user_id"], "callee": req.target_user_id,
        "status": "ringing", "created": time.time(), "caller_name": req.caller_name,
    }
    await _send(target, {"type": "incoming_call", "call_id": cid, "caller_name": req.caller_name})
    return {"status": "ringing", "call_id": cid}


@router.websocket("/ws")
async def signalling_socket(ws: WebSocket):
    await ws.accept()
    peer = None
    try:
        hello = json.loads(await asyncio.wait_for(ws.receive_text(), 15))
        if hello.get("type") != "register":
            await ws.close(code=4400)
            return
        uid = str(hello.get("user_id", "")).strip()[:80]
        name = str(hello.get("name", "")).strip()[:80]
        if not uid or not name or not _match(str(hello.get("access_code", "")), settings.LOCAL_CALL_ACCESS_CODE):
            await ws.send_json({"type": "error", "message": "Invalid access code or user details."})
            await ws.close(code=4401)
            return
        peer = {"user_id": uid, "name": name, "ws": ws, "is_admin": _admin(str(hello.get("admin_code", "")))}
        previous = connected_users.get(uid)
        if previous:
            try:
                await previous["ws"].close(code=4001)
            except Exception:
                pass
        connected_users[uid] = peer
        await _send(peer, {"type": "registered", "user_id": uid, "is_admin": peer["is_admin"], "monitoring_enabled": monitoring_enabled})
        await _broadcast_presence()
        while True:
            msg = json.loads(await ws.receive_text())
            kind = msg.get("type")
            cid = str(msg.get("call_id", ""))
            call = active_calls.get(cid) or pending_calls.get(cid)
            if kind == "heartbeat":
                await _send(peer, {"type": "heartbeat"})
            elif kind == "accept_call":
                call = pending_calls.get(cid)
                if not call or call["callee"] != uid or time.time() - call["created"] > 40:
                    await _send(peer, {"type": "error", "message": "Call expired or unavailable."})
                    continue
                call["status"] = "consent_pending"
                await _send(peer, {"type": "consent_required", "call_id": cid, "disclosure": "The caller requests permission to record this call and analyze its audio for potential scam indicators. If you agree, the complete call audio and transcript will be stored in VaniShield Call Vault for authorized administrators. You may decline; declining disables recording and AI analysis."})
            elif kind == "consent_response":
                if not call or call.get("callee") != uid or call.get("status") != "consent_pending":
                    continue
                if not bool(msg.get("consent")):
                    pending_calls.pop(cid, None)
                    await _notify_call(call, {"type": "call_ended", "call_id": cid, "reason": "consent_declined"})
                    continue
                call.update({
                    "status": "active", "consent": True, "monitoring_enabled": monitoring_enabled,
                    "started_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                    "started_epoch": time.time(), "transcript_parts": [], "reports": [], "recording_token": secrets.token_urlsafe(32),
                })
                try:
                    call["db_id"] = await _create_call_record(call)
                except Exception as exc:
                    log.warning("Call record creation failed: %s", type(exc).__name__)
                    await _notify_call(call, {"type": "error", "message": "Secure call storage is unavailable; call not started."})
                    pending_calls.pop(cid, None)
                    continue
                pending_calls.pop(cid, None)
                active_calls[cid] = call
                callee_peer = connected_users.get(call["callee"])
                caller_peer = connected_users.get(call["caller"])
                active_message = {"type": "call_active", "call_id": cid, "monitoring_enabled": monitoring_enabled}
                if callee_peer:
                    await _send(callee_peer, {**active_message, "recording_token": call["recording_token"]})
                if caller_peer:
                    await _send(caller_peer, active_message)
            elif kind in ("offer", "answer", "ice_candidate"):
                if not call or uid not in (call.get("caller"), call.get("callee")):
                    continue
                payload = msg.get("payload")
                if len(json.dumps(payload)) > MAX_SIGNAL_BYTES:
                    continue
                other_id = call["callee"] if uid == call["caller"] else call["caller"]
                other = connected_users.get(other_id)
                if other:
                    await _send(other, {"type": kind, "call_id": cid, "from": uid, "payload": payload})
            elif kind == "analysis_window":
                if not call or uid != call.get("callee") or call.get("status") != "active" or not call.get("consent") or not call.get("monitoring_enabled"):
                    continue
                try:
                    raw = base64.b64decode(msg.get("audio", ""), validate=True)
                    if len(raw) > 2_000_000:
                        continue
                    stt = await transcribe_audio(raw, "window.webm")
                    transcript = (stt.get("transcript") or "").strip()
                    if transcript:
                        call["transcript_parts"].append(transcript)
                        report = await analyse_threat(transcript)
                        call["reports"].append({"transcript": transcript, "analysis": report, "at": time.time()})
                        all_indicators = []
                        seen_evidence = set()
                        all_recommendations = []
                        for item in call["reports"]:
                            for indicator in item["analysis"].get("indicators", []):
                                key = (indicator.get("category"), indicator.get("evidence"))
                                if key not in seen_evidence:
                                    seen_evidence.add(key)
                                    all_indicators.append(indicator)
                            for recommendation in item["analysis"].get("recommendations", []):
                                if recommendation not in all_recommendations:
                                    all_recommendations.append(recommendation)
                        levels = [item["analysis"].get("threat_level", "low") for item in call["reports"]]
                        overall = "high" if "high" in levels else ("moderate" if "moderate" in levels else ("unclear" if "unclear" in levels and set(levels) == {"unclear"} else "low"))
                        call["final_report"] = {
                            "status": "completed",
                            "threat_level": overall,
                            "summary": f"Aggregated assessment across {len(call['reports'])} twelve-second analysis windows.",
                            "indicators": all_indicators,
                            "recommendations": all_recommendations,
                            "disclaimer": "AI-assisted assessment, not proof of fraud or caller identity.",
                            "windows_analyzed": len(call["reports"]),
                        }
                        await _save_call(call)
                        await _notify_call(call, {"type": "analysis", "call_id": cid, "transcript": transcript, "threat_analysis": report})
                except Exception as exc:
                    log.warning("Window analysis failed: %s", type(exc).__name__)
                    await _send(peer, {"type": "analysis_error", "message": "Analysis window failed; the call can continue."})
            elif kind == "hangup":
                if call and uid in (call.get("caller"), call.get("callee")):
                    await _notify_call(call, {"type": "call_ended", "call_id": cid, "reason": "hangup"})
                    pending_calls.pop(cid, None)
    except (WebSocketDisconnect, asyncio.TimeoutError):
        pass
    except Exception:
        log.exception("WebRTC signalling socket failed")
    finally:
        if peer and connected_users.get(peer["user_id"]) is peer:
            connected_users.pop(peer["user_id"], None)
            await _broadcast_presence()
        for cid, call in list(active_calls.items()):
            if peer and peer["user_id"] in (call.get("caller"), call.get("callee")):
                call["status"] = "interrupted"
                await _notify_call(call, {"type": "peer_disconnected", "call_id": cid})


async def _broadcast_presence():
    data = {"type": "presence", "users": [{"user_id": p["user_id"], "name": p["name"], "is_admin": p["is_admin"]} for p in connected_users.values()]}
    for p in list(connected_users.values()):
        try:
            await _send(p, data)
        except Exception:
            pass


@router.post("/recording/{call_id}")
async def upload_complete_recording(
    call_id: str,
    request: Request,
    x_recording_token: str = Header(default="", alias="X-Recording-Token"),
):
    call = active_calls.get(call_id)
    if not call or call.get("status") != "active" or not call.get("consent"):
        raise HTTPException(404, "Active consented call not found.")
    if not _match(x_recording_token, call.get("recording_token", "")):
        raise HTTPException(403, "Invalid recording upload token.")
    if call.get("recording_uploaded"):
        return {"status": "already_saved"}
    audio = await request.body()
    if not audio or len(audio) > 100_000_000:
        raise HTTPException(413, "Recording is empty or exceeds the 100 MB limit.")
    mime = request.headers.get("content-type", "audio/webm")
    try:
        await _upload_recording(call, audio, mime)
        call["ended_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        call["ended_epoch"] = time.time()
        await _save_call(call, completed=True)
        call["recording_uploaded"] = True
        await _notify_call(call, {"type": "recording_saved", "call_id": call_id})
        await _notify_call(call, {"type": "call_ended", "call_id": call_id, "reason": "recording_saved"})
        active_calls.pop(call_id, None)
        return {"status": "saved"}
    except Exception as exc:
        log.warning("Recording upload failed: %s", type(exc).__name__)
        raise HTTPException(502, "Recording could not be saved. Keep the call session open and retry.") from exc


@router.get("/vault")
async def call_vault(x_call_admin_code: str = Header(default="", alias="X-Call-Admin-Code")):
    if not _admin(x_call_admin_code):
        raise HTTPException(403, "Admin access required.")
    response = await _supabase_request("GET", "/rest/v1/calls?provider=eq.local_webrtc&select=*&order=created_at.desc&limit=100")
    return {"calls": response.json()}


@router.get("/vault/{call_id}/recording")
async def vault_recording(call_id: str, x_call_admin_code: str = Header(default="", alias="X-Call-Admin-Code")):
    if not _admin(x_call_admin_code):
        raise HTTPException(403, "Admin access required.")
    response = await _supabase_request("GET", f"/rest/v1/calls?id=eq.{call_id}&provider=eq.local_webrtc&select=recording_storage_path")
    rows = response.json()
    if not rows or not rows[0].get("recording_storage_path"):
        raise HTTPException(404, "Recording not found.")
    path = rows[0]["recording_storage_path"]
    bucket = settings.SUPABASE_BUCKET or "call-recordings"
    signed = await _supabase_request("POST", f"/storage/v1/object/sign/{bucket}/{path}", content=json.dumps({"expiresIn": 300}), headers={"Content-Type": "application/json"})
    data = signed.json()
    return {"signed_url": settings.SUPABASE_URL.rstrip("/") + "/storage/v1" + data.get("signedURL", "")}
