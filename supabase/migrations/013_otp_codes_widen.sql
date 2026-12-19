-- ════════════════════════════════════════════════════════
-- Migration 013: Widen otp_codes.otp to VARCHAR(64)
--
-- src/lib/otp.ts stores only an HMAC-SHA256 hex hash of the OTP
-- (64 chars), never the plaintext code. Migrations 001/006 created
-- otp as VARCHAR(6), so every OTP insert fails (value too long)
-- and login fails closed until this runs.
-- Idempotent: widening an already-VARCHAR(64)+ column is a no-op
-- semantically; safe to re-run.
-- NOT YET APPLIED — run manually in Supabase SQL editor / CLI.
-- ════════════════════════════════════════════════════════

ALTER TABLE IF EXISTS otp_codes
  ALTER COLUMN otp TYPE VARCHAR(64);

-- Existing rows (if any) hold legacy plaintext codes that will no
-- longer verify against the HMAC comparison; they expire in
-- 10 minutes anyway. Clear them so no plaintext code lingers.
DELETE FROM otp_codes WHERE length(otp) < 64;
