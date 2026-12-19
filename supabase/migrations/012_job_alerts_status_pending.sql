-- ═══════════════════════════════════════════════════════════════
-- Migration 012: Canonicalise job_alerts.status to 'pending'
--
-- 'pending' is the value the rest of the system already expects:
--   * migration 003 default + status comment (pending|accepted|declined|expired)
--   * migration 004 accept_job_atomic (rejects alerts not 'pending')
--   * GET /api/workers/alerts (worker inbox reads status='pending')
-- SOS/dispatch writers were inserting 'sent' (migration 001's default),
-- so those alerts never appeared in the worker inbox and could not be
-- accepted through the atomic RPC. App code now writes 'pending'
-- everywhere; this migration fixes existing rows and the DB default.
-- ═══════════════════════════════════════════════════════════════

UPDATE job_alerts SET status = 'pending' WHERE status = 'sent';

ALTER TABLE job_alerts ALTER COLUMN status SET DEFAULT 'pending';

ALTER TABLE job_alerts DROP CONSTRAINT IF EXISTS job_alerts_status_check;
ALTER TABLE job_alerts ADD CONSTRAINT job_alerts_status_check CHECK (
  status IN ('pending', 'viewed', 'accepted', 'declined', 'expired')
);
