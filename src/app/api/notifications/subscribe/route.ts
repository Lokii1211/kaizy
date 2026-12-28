import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getUserFromRequest } from '@/lib/auth';
import {parseBrowserSubscription} from '@/lib/push-subscription';

// ═══════════════════════════════════════
// POST /api/notifications/subscribe — Store/clear a user's web push subscription
// ═══════════════════════════════════════

export async function POST(req: NextRequest) {
  try {
    const jwt = await getUserFromRequest(req.cookies);
    if (!jwt?.sub) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }
    const userId = jwt.sub;

    const body = await req.json();

    // Unsubscribe: clear the stored token
    if (body?.action === 'unsubscribe') {
      if(typeof body.endpoint !== "string") return NextResponse.json({success:false,error:"Device endpoint required"},{status:400});
      const {data:stored,error:readError}=await supabaseAdmin.from("users").select("fcm_token").eq("id",userId).maybeSingle();
      if(readError) return NextResponse.json({success:false,error:"Could not read subscription"},{status:503});
      let endpoint;
      try{endpoint=parseBrowserSubscription(JSON.parse(stored?.fcm_token||"null"))?.endpoint;}catch{}
      if(endpoint!==body.endpoint) return NextResponse.json({success:true,message:"This device is not registered"});
      const { error } = await supabaseAdmin
        .from('users')
        .update({ fcm_token: null })
        .eq('id', userId).eq("fcm_token",stored!.fcm_token);

      if (error) {
        console.error('[notifications/subscribe unsubscribe error]', error);
        return NextResponse.json({ success: false, error: 'Failed to clear subscription' }, { status: 500 });
      }

      return NextResponse.json({ success: true, message: 'Unsubscribed' });
    }

    // Subscribe: expect a PushSubscription-shaped object { endpoint, keys: { p256dh, auth } }
    const subscription=parseBrowserSubscription(body);
    if(!subscription) return NextResponse.json({success:false,error:"Invalid or unsupported push subscription"},{status:400});
    const { error } = await supabaseAdmin
      .from('users')
      .update({ fcm_token: JSON.stringify(subscription) })
      .eq('id', userId);

    if (error) {
      console.error('[notifications/subscribe error]', error);
      return NextResponse.json({ success: false, error: 'Failed to save subscription' }, { status: 500 });
    }

    return NextResponse.json({ success: true, message: 'Subscribed' });
  } catch (error) {
    console.error('[notifications/subscribe error]', error);
    return NextResponse.json({ success: false, error: 'Server error' }, { status: 500 });
  }
}
