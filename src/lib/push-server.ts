import "server-only";
import { supabaseAdmin } from "./supabase";
import {parseBrowserSubscription} from "./push-subscription";

// ═══════════════════════════════════════════════════════
// SERVER-ONLY push notification dispatch.
// Isolated from supabase.ts because supabase.ts is also imported
// by client components (for the browser `supabase` client export),
// and `web-push` depends on Node-only modules (tls, net, etc.) that
// cannot be bundled into client code. The `server-only` import above
// makes Next.js throw a build error if this file is ever imported
// from a client component, instead of a confusing bundler crash.
// ═══════════════════════════════════════════════════════

let webPushConfigured: boolean | null = null;
let warnedPushNotConfigured = false;

// No-ops silently if web-push isn't installed, VAPID keys aren't set, or the
// user has no stored push subscription. Never throws.
export type PushResult = "accepted" | "not_configured" | "not_subscribed" | "invalid_subscription" | "wrong_device" | "expired" | "delivery_failed";
export function pushConfigured() {
  return Boolean((process.env.VAPID_PUBLIC_KEY || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);
}
export async function sendPushNotification(userId: string, title: string, body: string, url?: string, expectedEndpoint?: string): Promise<PushResult> {
  const vapidPublicKey = process.env.VAPID_PUBLIC_KEY || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY;
  const vapidSubject = process.env.VAPID_SUBJECT;

  if (!vapidPublicKey || !vapidPrivateKey || !vapidSubject) {
    if (!warnedPushNotConfigured) {
      console.log('[push] VAPID keys not configured, skipping push notifications');
      warnedPushNotConfigured = true;
    }
    return "not_configured";
  }

  try {
    const { data: user, error } = await supabaseAdmin
      .from('users')
      .select('fcm_token')
      .eq('id', userId)
      .single();

    if (error) return "delivery_failed";
    if (!user?.fcm_token) return "not_subscribed";

    let subscription;
    try {
      subscription = parseBrowserSubscription(JSON.parse(user.fcm_token));
    } catch {
      console.error('[push] stored fcm_token is not valid JSON, skipping');
      return "invalid_subscription";
    }

    if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
      return "invalid_subscription";
    }

    if (expectedEndpoint && subscription.endpoint !== expectedEndpoint) return "wrong_device";

    if (webPushConfigured === null) {
      try {
        const webpush = (await import('web-push')).default;
        webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
        webPushConfigured = true;
      } catch (err) {
        console.error('[push] web-push package not available, skipping push notifications:', err);
        webPushConfigured = false;
      }
    }

    if (!webPushConfigured) return "not_configured";

    const webpush = (await import('web-push')).default;
    try {await webpush.sendNotification(
      subscription,
      JSON.stringify({ title, body, url: url || '/', icon: '/icon-192.png' }),
      { timeout:3500, TTL:expectedEndpoint?60:url==='/dashboard/worker'?40:3600, urgency:'high' }
    );return "accepted";}catch(error:unknown){
      const status=(error as {statusCode?:number})?.statusCode;
      if(status===404||status===410)await supabaseAdmin.from('users').update({fcm_token:null}).eq('id',userId).eq('fcm_token',user.fcm_token);
      return status===404||status===410 ? 'expired' : 'delivery_failed';
    }
  } catch (error) {
    console.warn('[push] Notification unavailable');
    return 'delivery_failed';
  }
}

// ═══ Combined helper: writes the in-app notification row AND attempts push ═══
// Drop-in replacement for the old createNotification — same signature,
// import it from '@/lib/push-server' instead of '@/lib/supabase'.
export async function createNotification(userId: string, type: string, title: string, body: string, data: Record<string, unknown> = {}) {
  const {error}=await supabaseAdmin.from('notifications').insert({ user_id: userId, type, title, body, data });
  if(error) console.warn('[push] In-app notification insert failed');

  // Push notifications are best-effort — never let a push failure break the in-app flow
  try {
    await sendPushNotification(userId, "Kaizy", type === "JOB_ALERT" ? "New job alert. Open Kaizy to check availability." : "You have a new update. Open Kaizy to view it.", typeof data?.url === 'string' ? data.url : undefined);
  } catch (err) {
    console.error('[push] createNotification push dispatch failed:', err);
  }
}
