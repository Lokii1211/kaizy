-- 015: Email + password authentication (replaces OTP login)
-- Apply in Supabase SQL editor before/with deploying password auth.
-- password_hash stores scrypt$N$r$p$salt$hash — never plaintext.

ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_set_at TIMESTAMPTZ;

-- One account per email (case-insensitive), only where email is set.
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique
  ON users (lower(email))
  WHERE email IS NOT NULL;

COMMENT ON COLUMN users.password_hash IS 'scrypt hash, format scrypt$N$r$p$saltB64$hashB64';
