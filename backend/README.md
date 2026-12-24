# VaniShield AI Backend

FastAPI service for audio validation, transcription, transcript threat analysis and optional Exotel/Supabase call handling.

## Setup

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

Set `GROQ_API_KEY` in `.env`, then start:

```powershell
uvicorn app.main:app --host 127.0.0.1 --port 8001 --reload
```

Health: `GET /api/v1/health`  
OpenAPI: `http://127.0.0.1:8001/docs`

## Environment

See `.env.example`. Provider secrets belong only in the backend environment. Do not commit `.env`.

## Existing routes

- `GET /api/v1/health`
- `POST /api/v1/audio/upload`
- `POST /api/v1/audio/transcribe`
- `POST /api/v1/threat-intelligence/analyze`
- `POST /api/v1/exotel/call` (requires `X-VaniShield-Launch-Token`)
- `WS /api/v1/exotel/stream/{path_token}`

Exotel recording requires consent through the call flow. Supabase stores call metadata and private recordings when configured.

## Known limitations

Voice authenticity detection and trusted-contact identity verification are not currently operational. `migrations/003_identity_verification.sql` is a draft schema migration only; do not present it as a completed feature. The dashboard's event log is session-local, not persistent server telemetry.
