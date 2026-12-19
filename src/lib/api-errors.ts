import { NextResponse } from 'next/server';

// ═══════════════════════════════════════════════════════
// Graceful degradation helpers for API routes.
// Missing env / unconfigured DB must surface as 503 with a
// user-readable message — never a bare 500, never fake data.
// ═══════════════════════════════════════════════════════

/** True when supabaseAdmin can actually reach a database. */
export function isDbConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      (process.env.SUPABASE_SERVICE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  );
}

export function serviceUnavailable(
  error = 'Service temporarily unavailable. Please try again shortly.',
  extra: Record<string, unknown> = {}
) {
  return NextResponse.json({ success: false, error, ...extra }, { status: 503 });
}

/** 503 response when the DB is not configured, else null. */
export function dbUnavailableIfUnconfigured(
  error = 'Service temporarily unavailable. Please try again shortly.'
) {
  return isDbConfigured() ? null : serviceUnavailable(error);
}

export function isDbNotConfiguredError(error: unknown): boolean {
  return error instanceof Error && error.message.includes('Database not configured');
}

/**
 * Catch-block mapper: unconfigured DB → 503, anything else → fallback
 * status (500 unless the caller knows a better one, e.g. 502/503).
 */
export function dbErrorResponse(
  error: unknown,
  fallbackError: string,
  fallbackStatus = 500
) {
  if (isDbNotConfiguredError(error) || !isDbConfigured()) {
    return serviceUnavailable();
  }
  return NextResponse.json({ success: false, error: fallbackError }, { status: fallbackStatus });
}
