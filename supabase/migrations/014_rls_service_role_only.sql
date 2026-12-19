-- ════════════════════════════════════════════════════════
-- Migration 014: RLS hardening — service_role-only core tables
--
-- Problem found reviewing 001–012:
--   * 001 enabled RLS on users/bookings/messages/notifications but
--     created policies named "Service role full access" WITHOUT a
--     TO clause: `FOR ALL USING (true)` applies to PUBLIC, i.e.
--     the anon key gets full read/write on those tables.
--   * Every other table (worker_profiles, jobs, job_alerts,
--     reviews, worker_locations, …) never had RLS enabled, so the
--     anon key (shipped to browsers as NEXT_PUBLIC_*) can read and
--     write them directly via PostgREST, bypassing all API auth.
--   * Only otp_codes (006) was correctly service_role-only.
--
-- Fix: for every core table that exists, enable RLS, drop ALL
-- existing policies, revoke anon/authenticated grants, and add a
-- single service_role-only policy. Server API routes use the
-- service key (bypasses RLS); nothing else should touch tables.
--
-- ⚠️ BEFORE APPLYING (not yet applied — run manually):
--   1. SUPABASE_SERVICE_KEY must be set in the server env.
--      src/lib/supabase.ts falls back to the anon key when it is
--      missing; after this migration that fallback gets NO access
--      (by design — it was silently running as public before).
--   2. Browser code that queries Supabase directly with the anon
--      key (getSupabase()/supabase in client pages + realtime
--      subscriptions) will stop returning data. Those reads must
--      move behind authenticated API routes first, or this
--      migration will break those screens. Apply only once the
--      client no longer depends on anon table access.
--
-- Idempotent: existence-checked per table, policies dropped and
-- recreated; safe to re-run.
-- ════════════════════════════════════════════════════════

DO $$
DECLARE
  t TEXT;
  pol RECORD;
  core_tables TEXT[] := ARRAY[
    -- Tables created by migrations 001–011
    'users', 'worker_profiles', 'worker_pricing', 'market_pricing',
    'jobs', 'bookings', 'job_alerts', 'worker_locations', 'messages',
    'reviews', 'notifications', 'otp_codes', 'worker_strikes',
    'review_fraud_checks', 'deletion_requests', 'dispatch_sessions',
    'tracking_sessions', 'saved_locations', 'worker_photos',
    'hirer_reviews', 'bug_reports',
    -- Tables referenced by app code but not created by any migration
    -- (guarded by the existence check below if absent)
    'commission_ledger', 'commissions', 'disputes', 'earnings',
    'pricing_rules', 'referral_codes', 'referral_tracking', 'workers'
  ];
BEGIN
  FOREACH t IN ARRAY core_tables LOOP
    IF EXISTS (
      SELECT 1 FROM pg_tables
      WHERE schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);

      -- Drop every existing policy (incl. 001's public USING(true) ones)
      FOR pol IN
        SELECT policyname FROM pg_policies
        WHERE schemaname = 'public' AND tablename = t
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, t);
      END LOOP;

      -- Single service_role-only policy
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
        'service_role_only_' || t, t
      );

      -- Defense in depth: anon/authenticated get no table grants at all
      EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    END IF;
  END LOOP;
END $$;
