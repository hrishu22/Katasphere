-- =============================================================================
-- V11: Composite & Functional Performance Indexes for High-Concurrency Workloads
-- =============================================================================

-- 1. Functional index for case-insensitive college_name lookups on contests
CREATE INDEX IF NOT EXISTS idx_contests_college_name_lower
    ON contests (LOWER(college_name));

-- 2. Composite indexes for practice dashboard & user progress aggregations
CREATE INDEX IF NOT EXISTS idx_submissions_user_verdict
    ON submissions (user_id, verdict);

CREATE INDEX IF NOT EXISTS idx_submissions_user_problem_verdict
    ON submissions (user_id, problem_id, verdict);

-- 3. Composite index for contest participant solved-problem aggregations
CREATE INDEX IF NOT EXISTS idx_contest_submissions_participant_verdict
    ON contest_submissions (participant_id, verdict);

-- 4. Composite index for Google OAuth / social provider identity lookups
CREATE INDEX IF NOT EXISTS idx_auth_identities_provider_subject
    ON auth_identities (provider, provider_subject);

-- 5. Expiry index for scheduled OTP cleanup
CREATE INDEX IF NOT EXISTS idx_email_otps_expires_at
    ON email_otps (expires_at);
