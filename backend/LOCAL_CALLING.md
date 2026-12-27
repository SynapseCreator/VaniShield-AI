# Local browser calling (development)

This is browser-to-browser internet calling, not free PSTN/SIM telephone calling. Both parties need the app open.

## Secrets
Create `backend/.env` (never commit it):
```env
LOCAL_CALL_ACCESS_CODE=use-a-long-private-shared-code
LOCAL_CALL_ADMIN_CODE=use-a-different-long-admin-code
FRONTEND_URL=http://localhost:5173
GROQ_API_KEY=your-existing-groq-key
```
Access code permits presence registration; admin code authorizes the outbound dialer. Never expose either code in frontend environment variables.

## Run on Windows PowerShell
Terminal 1:
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m uvicorn app.main:app --host 0.0.0.0 --port 8001 --reload
```
Terminal 2:
```powershell
cd frontend
npm install
# frontend/.env.local: VITE_API_BASE_URL=http://localhost:8001
npm run dev -- --host 0.0.0.0
```

## Cloudflare Quick Tunnels
Install cloudflared. Run one tunnel for the frontend:
```powershell
cloudflared tunnel --url http://localhost:5173
```
Run another for the backend:
```powershell
cloudflared tunnel --url http://localhost:8001
```
Set `VITE_API_BASE_URL` in `frontend/.env.local` to the backend's generated HTTPS URL and restart Vite. Set backend `FRONTEND_URL` to the generated frontend origin and restart Uvicorn. Open the frontend HTTPS URL on the phone. Quick Tunnel hostnames change when restarted.

## Current MVP boundaries
- 16 kHz mono PCM16 is captured in the browser and sent over a WebSocket to the laptop. It is server-relayed, not peer-to-peer WebRTC/Opus.
- Calls, presence and pending call state are in-memory and reset on restart.
- Speech is transcribed in five-second windows using the existing Groq-backed STT service; this is not offline inference.
- Browser SpeechSynthesis speaks greeting and threat guidance; it is device/browser-dependent and is not server-generated streamed TTS.
- No PSTN/mobile-number calling, persistent call records, TURN relay, production-grade identity, or end-to-end encryption is provided.
- This is a local testing prototype. Do not use for emergency or sensitive calls.
