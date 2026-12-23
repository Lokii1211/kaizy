import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { createNotification } from '@/lib/push-server';
import { rateLimits, getClientIP } from '@/lib/rateLimit';
import { getUserFromRequest } from '@/lib/auth';

// ═══════════════════════════════════════
// POST /api/bookings/quote
// Worker sends diagnosis + quote to hirer
// Bible ref: Challenges Bible → 3-Stage Pricing
//   Stage 1: Visit charge (already paid)
//   Stage 2: Worker diagnoses → sends quote
//   Stage 3: Parts addon (if needed)
// ═══════════════════════════════════════

interface QuoteRequest {
  bookingId: string;
  workerId?: string;
  diagnosis: string;         // What the worker found
  complexityLevel: 'simple' | 'medium' | 'complex';
  suggestedAmount: number;   // Worker's quote in ₹
  partsNeeded?: { name: string; cost: number }[];
  estimatedDuration: string; // e.g., "30 min", "1-2 hours"
}

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIP(req.headers);
    const rl = rateLimits.api(ip);
    if (!rl.allowed) {
      return NextResponse.json({ success: false, error: 'Too many requests' }, { status: 429 });
    }

    const jwt = await getUserFromRequest(req.cookies);
    if (!jwt?.sub) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const body: QuoteRequest = await req.json();
    const { bookingId, diagnosis, complexityLevel, suggestedAmount, partsNeeded, estimatedDuration } = body;
    const workerId = jwt.sub; // never trust body.workerId

    if (!bookingId || !diagnosis || !suggestedAmount) {
      return NextResponse.json({ success: false, error: 'Missing required fields' }, { status: 400 });
    }

    // Validate suggested amount within complexity bounds
    const bounds: Record<string, { min: number; max: number }> = {
      simple: { min: 100, max: 500 },
      medium: { min: 300, max: 1200 },
      complex: { min: 700, max: 3000 },
    };

    const range = bounds[complexityLevel] || bounds.medium;
    if(!Number.isSafeInteger(suggestedAmount) || suggestedAmount<range.min || suggestedAmount>range.max ||
      typeof diagnosis!=="string" || !diagnosis.trim() || diagnosis.length>1500 ||
      (partsNeeded!=null && (!Array.isArray(partsNeeded) || partsNeeded.length>50 || partsNeeded.some(p=>!p || !Number.isSafeInteger(p.cost) || p.cost<0 || p.cost>100000)))) {
      return NextResponse.json({success:false,error:"Check quote amount, diagnosis and parts."},{status:400});
    }
    const clampedAmount=suggestedAmount;

    // Calculate parts total
    const partsCost = (partsNeeded || []).reduce((sum, p) => sum + (p.cost || 0), 0);
    const totalQuote = clampedAmount + partsCost;

    // Fetch booking to verify worker ownership and get hirer
    const { data: booking, error: bookingErr } = await supabaseAdmin
      .from('bookings')
      .select('*, jobs(hirer_id, trade)')
      .eq('id', bookingId)
      .single();

    if (bookingErr || !booking) {
      return NextResponse.json({ success: false, error: 'Booking not found' }, { status: 404 });
    }

    if (!booking.worker_id || booking.worker_id !== jwt.sub) {
      return NextResponse.json({ success: false, error: 'Unauthorized: Only the assigned worker can submit a quote' }, { status: 403 });
    }

    // Get worker name
    const { data: worker } = await supabaseAdmin
      .from('users')
      .select('name')
      .eq('id', workerId)
      .single();

    const {data:saved,error:saveError}=await supabaseAdmin.from("bookings").update({
      worker_diagnosis:diagnosis.trim(),worker_quote:clampedAmount,parts_cost:partsCost,
      quote_sent_at:new Date().toISOString(),status:"quote_sent"
    }).eq("id",bookingId).eq("worker_id",workerId).in("status",["arrived","quote_rejected"])
      .is("quote_approved_at",null).select("id").maybeSingle();
    if(saveError || !saved)return NextResponse.json({success:false,error:"Quote not saved. Check booking status."},{status:409});

    // Notify hirer with quote
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const hirerId = (booking as any)?.jobs?.hirer_id || booking.hirer_id;

    if (hirerId) {
      await createNotification(
        hirerId,
        'QUOTE_RECEIVED',
        `💰 ${worker?.name || 'Worker'} sent a quote: ₹${totalQuote}`,
        `Diagnosis: ${diagnosis}. ${partsCost > 0 ? `Parts: ₹${partsCost}. ` : ''}Duration: ~${estimatedDuration}. Approve or reject in the app.`,
        {
          bookingId,
          workerId,
          diagnosis,
          quotedAmount: clampedAmount,
          partsCost,
          totalQuote,
          estimatedDuration,
        }
      ).catch(()=>console.warn("Quote notification unavailable"));
    }

    return NextResponse.json({
      success: true,
      data: {
        bookingId,
        diagnosis,
        complexityLevel,
        labourCharge: clampedAmount,
        partsCost,
        totalQuote,
        estimatedDuration,
        quoteSentAt: new Date().toISOString(),
        message: 'Quote sent to customer. Waiting for approval.',
      },
    });
  } catch (error) {
    console.error('[quote error]', error);
    return NextResponse.json({ success: false, error: 'Failed to send quote' }, { status: 500 });
  }
}

// ═══════════════════════════════════════
// PATCH /api/bookings/quote
// Hirer approves or rejects worker's quote
// ═══════════════════════════════════════
export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const { bookingId, action, hirerId } = body; // action: 'approve' | 'reject'

    if (!bookingId || !action) {
      return NextResponse.json({ success: false, error: 'bookingId and action required' }, { status: 400 });
    }

    const jwt = await getUserFromRequest(req.cookies);
    if (!jwt?.sub) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const { data: booking, error } = await supabaseAdmin
      .from('bookings')
      .select('*, jobs(trade, hirer_id)')
      .eq('id', bookingId)
      .single();

    if (error || !booking) {
      return NextResponse.json({ success: false, error: 'Booking not found' }, { status: 404 });
    }

    const hirerIdOnBooking = booking.hirer_id || booking.jobs?.hirer_id;
    if (!hirerIdOnBooking || hirerIdOnBooking !== jwt.sub) {
      return NextResponse.json({ success: false, error: 'Unauthorized: Only the booking customer can approve or reject quotes' }, { status: 403 });
    }

    if(!["approve","reject"].includes(action))return NextResponse.json({success:false,error:"Invalid action"},{status:400});
    const total=Number(booking.worker_quote)+Number(booking.parts_cost || 0);
    if(booking.status!=="quote_sent" || !Number.isSafeInteger(total) || total<=0 || body.amount!==total)
      return NextResponse.json({success:false,error:"Quote changed. Review the latest amount."},{status:409});
    const approve=action==="approve";
    const status=approve?"arrived":"quote_rejected";
    const updates=approve?{status,total_amount:total,quote_approved_at:new Date().toISOString()}:{status};
    const {data:saved,error:saveError}=await supabaseAdmin.from("bookings").update(updates)
      .eq("id",bookingId).eq("status","quote_sent").eq("worker_quote",booking.worker_quote)
      .eq("parts_cost",booking.parts_cost).eq("quote_sent_at",booking.quote_sent_at).select("id").maybeSingle();
    if(saveError || !saved)return NextResponse.json({success:false,error:"Quote changed. Refresh and retry."},{status:409});
    return NextResponse.json({success:true,data:{status,approvedAmount:approve?total:null}});
  } catch (error) {
    console.error('[quote approve/reject error]', error);
    return NextResponse.json({ success: false, error: 'Failed to process' }, { status: 500 });
  }
}

// ═══════════════════════════════════════
// GET /api/bookings/quote?trade=electrician
// Returns standardized diagnosis SKU catalog packages (T-10 / UX-03)
// ═══════════════════════════════════════
const STANDARD_SKU_CATALOG: Record<string, { id: string; name: string; laborPrice: number; estDuration: string; complexity: 'simple' | 'medium' | 'complex' }[]> = {
  electrician: [
    { id: 'ele-01', name: 'Fan Capacitor / Regulator Replacement', laborPrice: 250, estDuration: '20-30 min', complexity: 'simple' },
    { id: 'ele-02', name: 'Switchboard / Socket Repair (1-3 points)', laborPrice: 350, estDuration: '30-45 min', complexity: 'simple' },
    { id: 'ele-03', name: 'MCB / Fuse Tripping Fault Diagnosis', laborPrice: 450, estDuration: '45-60 min', complexity: 'medium' },
    { id: 'ele-04', name: 'Inverter Wiring & Battery Connection', laborPrice: 650, estDuration: '60-90 min', complexity: 'medium' },
    { id: 'ele-05', name: 'Complete Room Wiring / Short Circuit Repair', laborPrice: 1200, estDuration: '2-3 hours', complexity: 'complex' },
  ],
  plumber: [
    { id: 'plm-01', name: 'Tap / Faucet Washer Leakage Fix', laborPrice: 200, estDuration: '20-30 min', complexity: 'simple' },
    { id: 'plm-02', name: 'Washbasin Drain Pipe Unclogging', laborPrice: 300, estDuration: '30-45 min', complexity: 'simple' },
    { id: 'plm-03', name: 'Toilet Flush Tank Mechanism Overhaul', laborPrice: 450, estDuration: '45-60 min', complexity: 'medium' },
    { id: 'plm-04', name: 'Motor Pump Pipeline Joint Replacement', laborPrice: 600, estDuration: '60-90 min', complexity: 'medium' },
    { id: 'plm-05', name: 'Overhead Tank Connection & Valve Overhaul', laborPrice: 950, estDuration: '2 hours', complexity: 'complex' },
  ],
  mechanic: [
    { id: 'mec-01', name: 'Two-Wheeler Puncture / Tube Replacement', laborPrice: 150, estDuration: '15-20 min', complexity: 'simple' },
    { id: 'mec-02', name: 'Spark Plug Cleaning & Battery Jumpstart', laborPrice: 250, estDuration: '20-30 min', complexity: 'simple' },
    { id: 'mec-03', name: 'Brake Shoe / Cable Adjustment', laborPrice: 350, estDuration: '30-45 min', complexity: 'simple' },
    { id: 'mec-04', name: 'Engine Oil Flush & Filter Replacement', laborPrice: 450, estDuration: '45 min', complexity: 'medium' },
    { id: 'mec-05', name: 'Carburetor / Chain Sprocket Overhaul', laborPrice: 800, estDuration: '90 min', complexity: 'complex' },
  ],
  ac_repair: [
    { id: 'ac-01', name: 'Filter Cleaning & Basic Jet Servicing', laborPrice: 450, estDuration: '45 min', complexity: 'simple' },
    { id: 'ac-02', name: 'AC Capacitor Replacement', laborPrice: 550, estDuration: '45 min', complexity: 'medium' },
    { id: 'ac-03', name: 'Gas Leakage Diagnosis & Top-up', laborPrice: 1400, estDuration: '60-90 min', complexity: 'complex' },
    { id: 'ac-04', name: 'Compressor PCB Circuit Repair', laborPrice: 1800, estDuration: '2 hours', complexity: 'complex' },
  ],
};

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const trade = (searchParams.get('trade') || 'electrician').toLowerCase();
  const packages = STANDARD_SKU_CATALOG[trade] || STANDARD_SKU_CATALOG.electrician;

  return NextResponse.json({
    success: true,
    data: {
      trade,
      packages,
    },
  });
}
