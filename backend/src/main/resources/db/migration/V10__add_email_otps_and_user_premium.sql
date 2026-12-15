-- =============================================================================
-- V10: Email OTP verification table + explicit is_premium tracking on users
-- =============================================================================

-- 1. Explicit premium purchase tracking on users (only true when user actually purchases Pro)
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS is_premium BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS premium_purchased_at TIMESTAMPTZ;

-- Backfill any existing users whose role is explicitly PREMIUM
UPDATE users
SET is_premium = TRUE,
    premium_purchased_at = COALESCE(premium_purchased_at, updated_at, NOW())
WHERE UPPER(role) = 'PREMIUM';

-- Ensure non-PREMIUM users explicitly start with is_premium = FALSE
UPDATE users
SET is_premium = FALSE
WHERE UPPER(role) <> 'PREMIUM' AND premium_purchased_at IS NULL;

-- 2. Email OTP table for secure registration and OTP-based login
CREATE TABLE IF NOT EXISTS email_otps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) NOT NULL,
    otp_hash VARCHAR(255) NOT NULL,
    purpose VARCHAR(32) NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    max_attempts INT NOT NULL DEFAULT 5,
    verified BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_otps_email_purpose_created
    ON email_otps (LOWER(email), purpose, created_at DESC);
