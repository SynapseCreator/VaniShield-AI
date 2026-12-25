# Secure outbound calling setup

The Voice Call page uses Supabase Auth for sign-in. The backend independently verifies every access token with the Supabase Auth server and checks the resulting user UUID against a server-side allowlist before contacting Exotel.

## 1. Supabase Auth

1. In the Supabase dashboard, open Authentication → Users.
2. Create or invite the intended operator account. Public sign-up is not provided by the Voice Call page.
3. Copy that account's UUID from the Users list.
4. In the backend environment, set:
   - `SUPABASE_URL`: project URL.
   - `SUPABASE_ANON_KEY`: publishable key (or legacy anon key).
   - `CALL_ALLOWED_USER_IDS`: the approved user UUID. Multiple UUIDs may be comma-separated.

The allowlist is authoritative. A valid Supabase account that is not on this list receives HTTP 403.

## 2. Frontend environment

Set these Vercel environment variables for the frontend and redeploy:

- `VITE_SUPABASE_URL`: same Supabase project URL.
- `VITE_SUPABASE_ANON_KEY`: publishable/anon key.
- `VITE_API_BASE_URL`: deployed FastAPI URL.

The publishable/anon key is intended for browser use. Never add the Supabase service-role key, Exotel API key/token, Exotel stream token, or any server launch secret to a `VITE_*` variable.

## 3. Backend environment

On Render, configure `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `CALL_ALLOWED_USER_IDS`, alongside the existing Exotel settings. Keep `SUPABASE_SERVICE_KEY` and all Exotel credentials in backend-only environment variables.

The public `GET /api/v1/exotel/status` endpoint reports only whether required configuration is present. It never returns secret values.

## 4. Behaviour and limits

- The browser signs in with an existing Supabase email/password account.
- The access token is held in page memory only; reloading the page requires signing in again.
- Before a call request, the browser asks the operator to confirm the destination number.
- The backend verifies the token against `/auth/v1/user`, checks the UUID allowlist, validates international phone number formatting, and limits each approved user to 3 call requests per 10 minutes per running backend process.
- The current rate limiter is in-memory and is suitable only as a basic single-instance safeguard. Use a shared rate-limit store before scaling to multiple instances.
- No call is placed by health checks, status checks, or build tests.

## 5. Verification

After configuring both environments and deploying the feature branch, verify:

1. The Voice Call page reports Supabase Auth and approved-caller allowlist as configured.
2. An approved user can sign in.
3. A signed-in but non-allowlisted account receives HTTP 403 if it attempts a call.
4. An expired/invalid session receives HTTP 401.
5. Only after the operator explicitly confirms a destination does the browser submit a call request.

Do not use a real destination number for automated tests. Perform a live call only after manually reviewing the number, Exotel trial/KYC status, consent prompt, and recording behaviour.
