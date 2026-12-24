# VaniShield AI

**AI-assisted voice-call scam risk assessment for safer conversations.**

VaniShield AI analyses call audio and transcripts for social-engineering indicators such as impersonation claims, urgency, emotional pressure, secrecy demands, requests for OTPs or credentials, remote-access instructions, and suspicious payment directions.

> **Important:** VaniShield provides decision-support signals, not proof that a caller is genuine or fraudulent. Transcript analysis does not authenticate a speaker or detect synthetic voice. Always verify sensitive requests through a separately obtained, trusted contact channel.

## Current MVP capabilities

- Audio upload and validation (WAV, FLAC and OGG; size limit configurable).
- Speech transcription through Groq Whisper (`whisper-large-v3-turbo`).
- Transcript-based threat analysis through Groq chat completions (`openai/gpt-oss-20b`).
- Evidence-backed indicators and practical recommendations.
- FastAPI backend and React + TypeScript dashboard.
- Exotel bidirectional call-stream integration, consent prompt and recording workflow (requires valid Exotel configuration).
- Supabase call-record storage (requires Supabase configuration).

## Not yet implemented / not to be represented as live

- Operational synthetic-voice / deepfake detection.
- Completed trusted-contact identity-verification workflow. The migration draft is present, but the API route and service are not implemented.
- Persistent dashboard event logs and server resource monitoring.
- A production-ready owner authentication / multi-user access layer.

## Architecture

```text
React + TypeScript dashboard
          |
          | REST API
          v
FastAPI backend
  |-- audio validation
  |-- Groq Whisper transcription
  |-- Groq LLM threat analysis
  |-- Exotel WebSocket audio stream (optional)
  |-- Supabase call metadata + private recordings (optional)
```

## Run locally (Windows PowerShell)

### 1. Backend

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
Copy-Item .env.example .env
```

Set `GROQ_API_KEY` in `backend/.env`. Do not commit `.env` or paste secrets into issue trackers, chat, or screenshots.

Start the API:

```powershell
uvicorn app.main:app --host 127.0.0.1 --port 8001 --reload
```

Check `http://127.0.0.1:8001/api/v1/health` and API docs at `http://127.0.0.1:8001/docs`.

### 2. Frontend

Open a second terminal:

```powershell
cd frontend
npm install
```

Create `frontend/.env.local`:

```dotenv
VITE_API_BASE_URL=http://127.0.0.1:8001
```

Then run:

```powershell
npm run dev
```

Open the Vite URL shown in the terminal (normally `http://localhost:5173`).

For a production frontend, set `VITE_API_BASE_URL` to the public HTTPS URL of the deployed backend in the hosting provider's environment settings, then rebuild/redeploy. Do not use `localhost` or `127.0.0.1` in a deployed frontend.

## API endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/v1/health` | Backend health |
| POST | `/api/v1/audio/upload` | Validate uploaded audio |
| POST | `/api/v1/audio/transcribe` | Transcribe audio |
| POST | `/api/v1/threat-intelligence/analyze` | Analyse a transcript |
| POST | `/api/v1/exotel/call` | Request an outbound Exotel call (launch token required) |
| WS | `/api/v1/exotel/stream/{token}` | Authenticated Exotel media stream |

## Exotel and Supabase (optional)

Configure the relevant values in `backend/.env` using your provider dashboard. Keep API credentials server-side. The current backend configuration defaults to `https://api.exotel.com`; set `EXOTEL_BASE_URL` explicitly if your Exotel account requires a different regional endpoint.

Exotel streaming requires a publicly reachable HTTPS/WSS backend URL and a valid WebSocket stream token. The call launch endpoint requires `CALL_LAUNCH_TOKEN`. Supabase service-role credentials must remain backend-only.

## Deployment checklist

- Deploy the FastAPI backend to a Python-compatible host.
- Configure backend environment variables in the host's secret manager.
- Deploy the frontend to a static hosting provider.
- Set the frontend build variable `VITE_API_BASE_URL` to the deployed backend URL.
- Configure backend CORS `FRONTEND_URL` to the exact deployed frontend origin.
- Verify `/api/v1/health`, then test upload, transcription and threat analysis with a short non-sensitive sample.
- Configure Exotel/Supabase only if those integrations are part of the live demo.
- Never include `.env`, API keys, service-role keys, launch tokens, phone numbers or private recordings in the public repository or demo video.

## Responsible-use note

Threat levels are model-assisted assessments of transcript content. A low result does not establish identity or guarantee safety; an unclear result means there is insufficient evidence. VaniShield is not a replacement for independent verification, emergency services, or human judgement.
