
-- VaniShield AI
-- Migration 003: Registered Trusted Contact Verification
-- Single-owner MVP
--
-- This migration preserves existing calls and recordings.
-- No existing call records are deleted or rewritten.

BEGIN;

-- 1. Extend existing calls table.
ALTER TABLE public.calls
    ADD COLUMN IF NOT EXISTS identity_status
        TEXT NOT NULL DEFAULT 'unverified',
    ADD COLUMN IF NOT EXISTS identity_verified_at
        TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS identity_verification_method
        TEXT,
    ADD COLUMN IF NOT EXISTS verified_contact_id
        UUID;

-- 2. Trusted contacts.
CREATE TABLE IF NOT EXISTS public.trusted_contacts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    display_name TEXT NOT NULL,

    -- Encrypt phone numbers in the backend before storing.
    phone_encrypted TEXT NOT NULL,

    -- Last four digits are only for dashboard display.
    phone_last4 TEXT NOT NULL,

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Identity verification challenges.
CREATE TABLE IF NOT EXISTS public.identity_challenges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    call_id UUID NOT NULL
        REFERENCES public.calls(id) ON DELETE CASCADE,

    contact_id UUID NOT NULL
        REFERENCES public.trusted_contacts(id),

    -- SHA-256 hash of a cryptographically random token.
    challenge_hash TEXT NOT NULL UNIQUE,

    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (
            status IN (
                'pending',
                'approved',
                'denied',
                'expired',
                'cancelled'
            )
        ),

    verification_method TEXT NOT NULL DEFAULT 'trusted_contact_link',

    expires_at TIMESTAMPTZ NOT NULL,

    attempt_count INTEGER NOT NULL DEFAULT 0
        CHECK (attempt_count >= 0),

    approved_at TIMESTAMPTZ,
    denied_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Useful indexes.
CREATE INDEX IF NOT EXISTS idx_identity_challenges_call
    ON public.identity_challenges(call_id);

CREATE INDEX IF NOT EXISTS idx_identity_challenges_contact
    ON public.identity_challenges(contact_id);

CREATE INDEX IF NOT EXISTS idx_identity_challenges_status_expiry
    ON public.identity_challenges(status, expires_at);

CREATE INDEX IF NOT EXISTS idx_trusted_contacts_active
    ON public.trusted_contacts(is_active);

-- 5. Foreign key for the verified contact.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'calls_verified_contact_id_fkey'
    ) THEN
        ALTER TABLE public.calls
            ADD CONSTRAINT calls_verified_contact_id_fkey
            FOREIGN KEY (verified_contact_id)
            REFERENCES public.trusted_contacts(id)
            ON DELETE SET NULL;
    END IF;
END $$;

-- 6. Validate identity status.
ALTER TABLE public.calls
    DROP CONSTRAINT IF EXISTS calls_identity_status_check;

ALTER TABLE public.calls
    ADD CONSTRAINT calls_identity_status_check
    CHECK (
        identity_status IN (
            'unverified',
            'pending',
            'verified',
            'failed',
            'expired',
            'unavailable'
        )
    );

-- 7. Lock down direct client access.
ALTER TABLE public.trusted_contacts
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.identity_challenges
    ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    public.trusted_contacts,
    public.identity_challenges
FROM anon, authenticated;

-- Backend service_role access remains server-side.
GRANT ALL ON TABLE
    public.trusted_contacts,
    public.identity_challenges
TO service_role;

COMMIT;
    