-- =============================================================================
-- V12: Round 3 Composite Indexes for Leaderboards, Tenant Contests & OTP Lookup
-- =============================================================================

-- 1. Tenant-scoped contest listing ordered by start time (AdminContestController / College dashboards)
CREATE INDEX IF NOT EXISTS idx_contests_tenant_start_time
    ON contests (tenant_id, start_time DESC);

-- 2. Leaderboard & rank (countAhead) covering index for high-concurrency exams
CREATE INDEX IF NOT EXISTS idx_contest_participants_leaderboard
    ON contest_participants (contest_id, total_score DESC, penalty_seconds ASC);

-- 3. Case-insensitive email + purpose + created_at index for fast OTP verification & cooldown checks
CREATE INDEX IF NOT EXISTS idx_email_otps_email_purpose_created
    ON email_otps (LOWER(email), purpose, created_at DESC);
