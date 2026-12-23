import { NextRequest, NextResponse } from 'next/server';
import { verifyJWT } from './lib/auth';

// ═══════════════════════════════════════════════════════
// KAIZY — EDGE MIDDLEWARE (verified auth)
// SECURITY: the kaizy_token JWT signature is VERIFIED (jose) before any
// identity/role is trusted. Client-supplied x-user-* headers are always
// stripped; verified identity is forwarded via request headers only.
// The kaizy_role cookie is a UI hint and is NEVER used for authorization.
// ═══════════════════════════════════════════════════════

// Public static / informational paths
const PUBLIC_INFO_PATHS = [
  '/welcome', '/recover',
  '/terms',
  '/privacy',
  '/refunds',
  '/worker-agreement',
  '/how-kaizy-earns',
  '/pricing',
  '/help',
  '/search',
  '/marketplace',
];

// Worker-only paths
const WORKER_PATHS = [
  '/dashboard/worker',
  '/dashboard/performance',
  '/active-job',
  '/worker/my-jobs',
  '/worker/job',
  '/worker/active-job',
  '/worker/payment-received',
  '/worker/review-hirer',
  '/earnings',
  '/schedule',
  '/kaizy-score',
  '/leaderboard',
  '/kaizy-pro',
  '/incentives',
  '/commission',
  '/job-photos',
  '/contractor',
  '/kaizylearn',
  '/onboarding/bank',
  '/onboarding/specialization',
  '/worker/profile',
  '/register/worker',
];

// Hirer-only paths
const HIRER_PATHS = [
  '/dashboard/hirer',
  '/hirer/my-jobs',
  '/hirer/sos',
  '/hirer/browse',
  '/hirer/booking',
  '/hirer/tracking',
  '/hirer/review',
  '/booking',
  '/post-job',
  '/my-bookings',
  '/tracking',
  '/saved-workers',
  '/saved-addresses',
  '/onboarding/hirer',
  '/profile',
  '/register/hirer',
];

/**
 * Forward the request with client identity headers stripped and, only
 * when the JWT verified, the verified identity injected.
 */
function forward(req: NextRequest, jwt: Awaited<ReturnType<typeof verifyJWT>>) {
  const headers = new Headers(req.headers);
  headers.delete('x-user-id');
  headers.delete('x-user-type');
  headers.delete('x-user-phone');
  if (jwt) {
    headers.set('x-user-id', jwt.sub);
    headers.set('x-user-type', jwt.userType);
    if (jwt.phone) headers.set('x-user-phone', jwt.phone);
  }
  return NextResponse.next({ request: { headers } });
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // ── 1. Static assets: pass through (no identity headers needed) ──
  if (
    pathname.startsWith('/_next') ||
    pathname === '/favicon.ico' ||
    pathname === '/robots.txt' ||
    pathname === '/sitemap.xml' ||
    pathname === '/sw.js'
  ) {
    return NextResponse.next();
  }

  // ── 2. Verify JWT signature + expiry. Forged/expired = unauthenticated. ──
  const token = req.cookies.get('kaizy_token')?.value;
  const jwt = token ? await verifyJWT(token) : null;
  const isAuthenticated = Boolean(jwt);
  const userType: 'worker' | 'hirer' | null = jwt ? jwt.userType : null;

  // ── 3. API routes: never redirect; strip spoofed identity headers and
  //       forward only the verified identity. Routes still verify the
  //       cookie themselves (defense in depth) and fail closed with 401.
  if (pathname.startsWith('/api/')) {
    return forward(req, jwt);
  }

  // ── 4. Handle /login route: skip if already authenticated ──
  if (pathname === '/login') {
    if (isAuthenticated && userType) {
      const dest = userType === 'worker' ? '/dashboard/worker' : '/dashboard/hirer';
      return NextResponse.redirect(new URL(dest, req.url));
    }
    return forward(req, jwt);
  }

  // ── 5. Handle root / route: instant role dispatch ──
  if (pathname === '/') {
    if (isAuthenticated && userType === 'worker') {
      return NextResponse.redirect(new URL('/dashboard/worker', req.url));
    }
    return forward(req, jwt);
  }

  // ── 6. Allow public informational routes ──
  if (PUBLIC_INFO_PATHS.some(p => pathname === p || pathname.startsWith(p + '/'))) {
    return forward(req, jwt);
  }

  // Allow public worker profile view only: exactly /worker/<id>.
  // Worker app pages (/worker/my-jobs, /worker/job/<id>,
  // /worker/payment-received, /worker/review-hirer/<id>, /worker/profile)
  // fall through to the auth guard below like every other app page.
  const workerSegment = pathname.match(/^\/worker\/([^/]+)$/)?.[1];
  const RESERVED_WORKER_SEGMENTS = ['profile', 'my-jobs', 'job', 'payment-received', 'review-hirer', 'active-job'];
  if (workerSegment && !RESERVED_WORKER_SEGMENTS.includes(workerSegment)) {
    return forward(req, jwt);
  }

  // ── 7. Unauthenticated access to protected routes → redirect to /login ──
  if (!isAuthenticated) {
    const loginUrl = new URL('/login', req.url);
    loginUrl.searchParams.set('redirect', pathname + req.nextUrl.search);
    return NextResponse.redirect(loginUrl);
  }

  // ── 8. Role-based route protection (role from verified JWT only) ──
  if (userType === 'worker') {
    if (HIRER_PATHS.some(p => pathname === p || pathname.startsWith(p + '/'))) {
      return NextResponse.redirect(new URL('/dashboard/worker', req.url));
    }
  } else if (userType === 'hirer') {
    if (WORKER_PATHS.some(p => pathname === p || pathname.startsWith(p + '/'))) {
      return NextResponse.redirect(new URL('/dashboard/hirer', req.url));
    }
  }

  return forward(req, jwt);
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|mp4|webm|woff|woff2|ttf|eot|css|js|json|txt|html|xml)$).*)',
  ],
};
