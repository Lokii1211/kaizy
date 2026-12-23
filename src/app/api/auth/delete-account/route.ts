import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { rateLimits, getClientIP } from '@/lib/rateLimit';
import { getUserFromRequest } from '@/lib/auth';

// ═══════════════════════════════════════
// POST /api/auth/delete-account
// DPDP Act 2023 compliance — data deletion
// Deactivate and queue a request for manual retention review.
// ═══════════════════════════════════════

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIP(req.headers);
    const rl = rateLimits.auth(ip);
    if (!rl.allowed) {
      return NextResponse.json({ success: false, error: 'Too many requests' }, { status: 429 });
    }

    const body = await req.json();
    const { reason } = body;

    // Cryptographically verify user from token
    const userPayload = await getUserFromRequest(req.cookies);
    if (!userPayload?.sub) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const userId = userPayload.sub;

    if(body.confirm!=="DELETE")return NextResponse.json({success:false,error:"Confirm account closure"},{status:400});
    const {data,error}=await supabaseAdmin.rpc("kaizy_request_closure",{p_user:userId,p_reason:typeof reason==="string"?reason.slice(0,500):""});
    if(!error && data==="busy")return NextResponse.json({success:false,error:"Finish open bookings and settle pending payments before requesting deletion."},{status:409});
    if(error || data!=="pending_review")return NextResponse.json({success:false,error:"Could not request account closure. Please retry."},{status:503});
    const response=NextResponse.json({success:true,data:{status:data}});
    response.cookies.delete("kaizy_token");
    response.cookies.delete("kaizy_role");
    return response;
  } catch (error) {
    console.error('[delete-account error]', error);
    return NextResponse.json({ success: false, error: 'Failed to process' }, { status: 500 });
  }
}
