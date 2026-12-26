import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getUserFromRequest } from '@/lib/auth';

// ═══════════════════════════════════════
// Real-time Chat API — Booking-scoped messaging
// GET: Fetch messages for a booking (requires auth or booking_id)
// POST: Send a message (sender_id from JWT)
// ═══════════════════════════════════════

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const bookingId = searchParams.get('booking_id');
    const requested=Number(searchParams.get('limit')||100);
    const limit=Number.isInteger(requested)?Math.max(1,Math.min(200,requested)):100;

    if (!bookingId) {
      return NextResponse.json({ success: true, data: [] });
    }

    const jwtUser = await getUserFromRequest(req.cookies);
    if (!jwtUser?.sub) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    // Verify user is party to booking
    const { data: bk,error: bookingError } = await supabaseAdmin
      .from('bookings')
      .select('hirer_id, worker_id, status, jobs(hirer_id)')
      .eq('id', bookingId)
      .single();

    if(bookingError && bookingError.code!=="PGRST116")return NextResponse.json({success:false,error:"Booking temporarily unavailable"},{status:503});
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bkRaw = bk as any;
    const isParty = bk && (bkRaw.hirer_id === jwtUser.sub || bkRaw.worker_id === jwtUser.sub || bkRaw.jobs?.hirer_id === jwtUser.sub);
    if (!isParty) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const { data, error } = await supabaseAdmin
      .from('messages')
      .select('id, booking_id, sender_id, message_type, content, created_at, is_read')
      .eq('booking_id', bookingId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if(error) throw error;

    return NextResponse.json({ success: true, data: (data || []).reverse(),canSend:Boolean(bkRaw.worker_id)&&!['cancelled','refunded'].includes(bkRaw.status) });
  } catch {
    return NextResponse.json({success:false,error:"Messages unavailable"},{status:503});
  }
}

function sanitizeMessageContent(raw: string): string {
  // Regex for 10-digit Indian phone numbers (including variations with spaces/hyphens/+91)
  const phoneRegex = /(?:\+91[\-\s]?)?[6-9]\d{4}[\-\s]?\d{5}\b|\b[6-9]\d{9}\b/g;
  // Regex for UPI VPA handles (e.g. name@okaxis, worker@upi, 9842112345@ybl)
  const upiRegex = /\b[a-zA-Z0-9.\-_]{2,64}@(okaxis|okhdfcbank|okicici|oksbi|ybl|ibl|axl|paytm|upi|apl|fbl|idfcbank|icici|sbi|hdfcbank|kotak)\b/gi;

  return raw
    .replace(phoneRegex, '[Contact details hidden for security]')
    .replace(upiRegex, '[Payment ID hidden for security]');
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { content, bookingId, messageId } = body;
    if(messageId!==undefined && (typeof messageId!=='string'||! /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(messageId)))return NextResponse.json({success:false,error:'Invalid message ID'},{status:400});

    if (typeof content!=="string" || content.length>2000 || !content.trim()) {
      return NextResponse.json({ success: false, error: 'Empty message' }, { status: 400 });
    }
    if (!bookingId) {
      return NextResponse.json({ success: false, error: 'bookingId required' }, { status: 400 });
    }

    const jwtUser = await getUserFromRequest(req.cookies);
    if (!jwtUser?.sub) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    // Verify booking party
    const { data: bk,error: bookingError } = await supabaseAdmin
      .from('bookings')
      .select('hirer_id, worker_id, status, jobs(hirer_id)')
      .eq('id', bookingId)
      .single();

    if(bookingError && bookingError.code!=="PGRST116")return NextResponse.json({success:false,error:"Booking temporarily unavailable"},{status:503});
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bkRaw = bk as any;
    const isParty = bk && (bkRaw.hirer_id === jwtUser.sub || bkRaw.worker_id === jwtUser.sub || bkRaw.jobs?.hirer_id === jwtUser.sub);
    if (!isParty) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const senderId = jwtUser.sub;
    if(!bkRaw.worker_id || ['cancelled','refunded'].includes(bkRaw.status))return NextResponse.json({success:false,error:'Conversation is read-only'},{status:409});
    const sanitizedContent = sanitizeMessageContent(content.trim());

    const { data, error } = await supabaseAdmin
      .from('messages')
      .insert({
        ...(messageId?{id:messageId}:{}),
        booking_id: bookingId,
        sender_id: senderId,
        content: sanitizedContent,
        message_type: 'text',
        is_read: false,
      })
      .select()
      .single();

    if (error) {
      if(messageId && error.code==='23505'){
        const {data:existing,error:lookupError}=await supabaseAdmin.from('messages').select('id, booking_id, sender_id, message_type, content, created_at, is_read').eq('id',messageId).eq('booking_id',bookingId).eq('sender_id',senderId).maybeSingle();
        if(lookupError)return NextResponse.json({success:false,error:"Retry temporarily unavailable"},{status:503});
        if(existing?.content===sanitizedContent)return NextResponse.json({success:true,data:existing});
        return NextResponse.json({success:false,error:'Message ID conflict'},{status:409});
      }
      console.error('[chat send]', error);
      return NextResponse.json({ success: false, error: "Send failed" },{status:503});
    }

    return NextResponse.json({ success: true, data });
  } catch {
    return NextResponse.json({ success: false, error: 'Send failed' },{status:503});
  }
}
