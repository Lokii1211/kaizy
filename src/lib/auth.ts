import { SignJWT, jwtVerify } from 'jose';

// ═══════════════════════════════════════════════════════
// KAIZY — PRODUCTION JWT AUTH LIBRARY
// Real tokens using jose (Edge-compatible)
// ═══════════════════════════════════════════════════════

const isProd = process.env.NODE_ENV === 'production';
const JWT_SECRET_STRING =
  process.env.JWT_SECRET ||
  (isProd ? '' : 'kaizy-dev-secret-do-not-use-in-production');
// SECURITY: fail closed — in production a missing/short secret means no
// token can be issued or verified. Never fall back to a known dev secret.
const secretUsable = JWT_SECRET_STRING.length >= 32;
if (isProd && !secretUsable) {
  console.error('[CRITICAL] JWT_SECRET missing or <32 chars in production — auth disabled (fail closed).');
}
const JWT_SECRET = new TextEncoder().encode(JWT_SECRET_STRING);

export interface JWTPayload {
  sub: string;        // userId (UUID from Supabase)
  phone: string;
  email?: string;
  userType: 'worker' | 'hirer';
  iat: number;
  exp: number;
}

/**
 * Generate a signed JWT token — 30-day expiry
 */
export async function generateJWT(
  userId: string,
  phone: string,
  userType: 'worker' | 'hirer',
  email?: string
): Promise<string> {
  if (!secretUsable) throw new Error('JWT_SECRET is not configured');
  const token = await new SignJWT({
    sub: userId,
    phone,
    ...(email ? { email } : {}),
    userType,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('30d')
    .sign(JWT_SECRET);

  return token;
}

/**
 * Verify and decode a JWT token
 * Returns null if invalid or expired
 */
export async function verifyJWT(token: string): Promise<JWTPayload | null> {
  if (!secretUsable || !token) return null;
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET, { algorithms: ['HS256'] });
    const claims = payload as Record<string, unknown>;
    if (
      typeof payload.sub !== 'string' || !payload.sub ||
      (claims.userType !== 'worker' && claims.userType !== 'hirer')
    ) {
      return null;
    }
    return {
      sub: payload.sub,
      phone: typeof claims.phone === 'string' ? claims.phone : '',
      email: typeof claims.email === 'string' ? claims.email : undefined,
      userType: claims.userType,
      iat: payload.iat as number,
      exp: payload.exp as number,
    };
  } catch {
    return null;
  }
}

/**
 * Extract the verified user from request cookies. Identity comes ONLY
 * from the signed kaizy_token cookie — never x-user-id/body fields.
 */
export async function getUserFromRequest(
  cookies: { get: (name: string) => { value: string } | undefined }
): Promise<JWTPayload | null> {
  const tokenCookie = cookies.get('kaizy_token');
  if (!tokenCookie?.value) return null;
  const user=await verifyJWT(tokenCookie.value);
  if(!user || !Number.isFinite(user.iat))return null;
  try {
    const { getSupabase }=await import("./supabase");
    const {data,error}=await getSupabase().from("users").select("is_active,user_type,password_set_at").eq("id",user.sub).maybeSingle();
    if(error || !data?.is_active || data.user_type!==user.userType)return null;
    if(data.password_set_at && Math.floor(Date.parse(data.password_set_at)/1000)>user.iat)return null;
    return user;
  }catch{return null;}
}

/**
 * Attach the session cookies to a response: kaizy_token (httpOnly,
 * the only credential) + kaizy_role (JS-readable UI hint, never
 * trusted for authorization).
 */
export function setSessionCookies(
  response: {
    cookies: {
      set: (
        name: string,
        value: string,
        options: Record<string, unknown>
      ) => void;
    };
  },
  token: string,
  userType: 'worker' | 'hirer'
) {
  const isProd = process.env.NODE_ENV === 'production';
  const thirtyDaysSeconds = 30 * 24 * 60 * 60;
  response.cookies.set('kaizy_token', token, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    maxAge: thirtyDaysSeconds,
    path: '/',
  });
  response.cookies.set('kaizy_role', userType, {
    httpOnly: false,
    secure: isProd,
    sameSite: 'lax',
    maxAge: thirtyDaysSeconds,
    path: '/',
  });
}
