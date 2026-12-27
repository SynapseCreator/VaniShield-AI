import asyncio, base64, io, json, logging, secrets, time, wave
from dataclasses import dataclass
from typing import Any
from fastapi import APIRouter, Header, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field
from app.config import settings
from app.services.audio_transcription import transcribe_audio
from app.services.threat_intelligence import analyse_threat

log=logging.getLogger(__name__)
router=APIRouter(prefix="/call",tags=["Local browser calling"])
SAMPLE_RATE=16000
WINDOW_BYTES=SAMPLE_RATE*2*5
connected_users: dict[str, Any]={}
pending_calls: dict[str, dict]={}
active_calls: dict[str, dict]={}

def matches(value: str, expected: str)->bool:
    return bool(expected) and secrets.compare_digest(value.encode(),expected.encode())

async def send(peer, data):
    await peer["ws"].send_json(data)

async def broadcast():
    data={"type":"presence","users":[{"user_id":p["user_id"],"name":p["name"],"is_admin":p["is_admin"]} for p in connected_users.values()]}
    for p in list(connected_users.values()):
        try: await send(p,data)
        except Exception: pass

@router.get("/local/status")
async def status():
    return {"mode":"local-browser-calling","access_code_configured":bool(settings.LOCAL_CALL_ACCESS_CODE),"admin_code_configured":bool(settings.LOCAL_CALL_ADMIN_CODE),"transport":"websocket-pcm16-16khz-mono","online_users":[{"user_id":p["user_id"],"name":p["name"],"is_admin":p["is_admin"]} for p in connected_users.values()]}

class DialRequest(BaseModel):
    target_user_id: str=Field(min_length=1,max_length=80)
    caller_name: str="VaniShield AI"

@router.post("/outbound")
async def outbound(req:DialRequest,x_call_admin_code:str=Header(default="",alias="X-Call-Admin-Code")):
    if not matches(x_call_admin_code,settings.LOCAL_CALL_ADMIN_CODE): raise HTTPException(401,"Invalid admin access code.")
    peer=connected_users.get(req.target_user_id)
    if not peer: raise HTTPException(404,"User is not online.")
    cid=secrets.token_urlsafe(18)
    pending_calls[cid]={"target":req.target_user_id,"status":"ringing"}
    await send(peer,{"type":"incoming_call","call_id":cid,"caller_name":req.caller_name,"timeout_seconds":30})
    async def expire():
        await asyncio.sleep(30)
        c=pending_calls.get(cid)
        if c and c["status"]=="ringing":
            pending_calls.pop(cid,None)
            try: await send(peer,{"type":"call_ended","call_id":cid,"reason":"timeout"})
            except Exception: pass
    asyncio.create_task(expire())
    return {"status":"ringing","call_id":cid}

@router.websocket("/ws")
async def socket(ws:WebSocket):
    await ws.accept(); peer=None; current=None; audio=bytearray()
    try:
        hello=json.loads(await asyncio.wait_for(ws.receive_text(),15))
        if hello.get("type")!="register": await ws.close(code=4400); return
        uid=str(hello.get("user_id","")).strip()[:80]; name=str(hello.get("name","")).strip()[:80]
        if not uid or not name or not matches(str(hello.get("access_code","")),settings.LOCAL_CALL_ACCESS_CODE):
            await ws.send_json({"type":"error","message":"Invalid access code or user details."}); await ws.close(code=4401); return
        peer={"user_id":uid,"name":name,"ws":ws,"is_admin":matches(str(hello.get("admin_code","")),settings.LOCAL_CALL_ADMIN_CODE)}
        old=connected_users.get(uid)
        if old:
            try: await old["ws"].close(code=4001)
            except Exception: pass
        connected_users[uid]=peer
        await send(peer,{"type":"registered","user_id":uid,"is_admin":peer["is_admin"]}); await broadcast()
        while True:
            msg=json.loads(await ws.receive_text()); kind=msg.get("type")
            if kind=="heartbeat": await send(peer,{"type":"heartbeat"})
            elif kind in ("accept_call","decline_call"):
                cid=str(msg.get("call_id","")); call=pending_calls.get(cid)
                if not call or call["target"]!=uid or call["status"]!="ringing":
                    await send(peer,{"type":"error","message":"Call expired or unavailable."}); continue
                if kind=="decline_call":
                    pending_calls.pop(cid,None); await send(peer,{"type":"call_ended","call_id":cid,"reason":"declined"})
                else:
                    call["status"]="active"; active_calls[cid]={"target":uid}; current=cid
                    await send(peer,{"type":"call_active","call_id":cid,"sample_rate":SAMPLE_RATE})
                    await send(peer,{"type":"bot_greeting","text":"Hello. VaniShield AI is listening. Please tell me what happened."})
            elif kind=="hangup":
                cid=str(msg.get("call_id") or current or ""); active_calls.pop(cid,None); pending_calls.pop(cid,None); current=None; audio.clear()
                await send(peer,{"type":"call_ended","call_id":cid,"reason":"hangup"})
            elif kind=="audio" and current and current in active_calls:
                try: chunk=base64.b64decode(msg.get("payload",""),validate=True)
                except Exception: continue
                if not chunk or len(chunk)>64000: continue
                audio.extend(chunk)
                while len(audio)>=WINDOW_BYTES:
                    window=bytes(audio[:WINDOW_BYTES]); del audio[:WINDOW_BYTES]
                    asyncio.create_task(analyse_window(peer,current,window))
    except (WebSocketDisconnect,asyncio.TimeoutError): pass
    except Exception: log.exception("Local call socket failed")
    finally:
        if peer and connected_users.get(peer["user_id"]) is peer:
            connected_users.pop(peer["user_id"],None); await broadcast()
        if current: active_calls.pop(current,None); pending_calls.pop(current,None)

async def analyse_window(peer,cid,pcm):
    if cid not in active_calls:return
    buf=io.BytesIO()
    with wave.open(buf,"wb") as wav:
        wav.setnchannels(1); wav.setsampwidth(2); wav.setframerate(SAMPLE_RATE); wav.writeframes(pcm)
    try:
        stt=await transcribe_audio(audio_data=buf.getvalue(),filename="live-window.wav",language=None)
        transcript=(stt.get("transcript") or "").strip()
        if not transcript:return
        result=await analyse_threat(transcript)
        if cid in active_calls and connected_users.get(peer["user_id"]) is peer:
            guidance=result.get("summary") or "Stay alert and verify the speaker's identity."
            await send(peer,{"type":"analysis","call_id":cid,"transcript":transcript,"threat_analysis":result,"spoken_guidance":guidance})
    except Exception as exc:
        log.warning("Live analysis failed: %s",type(exc).__name__)
        try: await send(peer,{"type":"analysis_error","message":"Live analysis is temporarily unavailable."})
        except Exception: pass
