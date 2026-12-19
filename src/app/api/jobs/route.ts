import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from '@/lib/supabase';
import { getUserFromRequest } from '@/lib/auth';

// ============================================================
// Jobs API — Fetches real jobs from Supabase
// GET: List/search jobs  |  POST: Create new job
// ============================================================

export async function GET(request: NextRequest) {
  const jwt = await getUserFromRequest(request.cookies);
  if (!jwt?.sub) {
    return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
  }
  const { searchParams } = new URL(request.url);
  const skill = searchParams.get("skill");
  const city = searchParams.get("city");
  const status = searchParams.get("status");
  const urgency = searchParams.get("urgency");
  const limit = parseInt(searchParams.get("limit") || "20");

  try {
    let query = supabaseAdmin
      .from('jobs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (skill) query = query.ilike('skill_required', skill);
    if (city) query = query.ilike('city', city);
    if (status) query = query.eq('status', status);
    if (urgency) query = query.eq('urgency', urgency);

    const { data, error } = await query;

    if (error) {
      console.error('[jobs GET error]', error);
    }

    return NextResponse.json({
      success: true,
      data: data || [],
      total: data?.length || 0,
    });
  } catch {
    return NextResponse.json({ success: true, data: [], total: 0 });
  }
}

// POST /api/jobs — Create new job posting
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { title, description, skillRequired, city, locality, amount, urgency, duration } = body;

    if (!skillRequired && !title) {
      return NextResponse.json(
        { success: false, error: "Missing required fields" },
        { status: 400 }
      );
    }

    const jwt = await getUserFromRequest(request.cookies);
    if (!jwt?.sub) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    const hirerId = jwt.sub;

    const { data: job, error } = await supabaseAdmin
      .from('jobs')
      .insert({
        title: title || `${skillRequired} service`,
        description: description || '',
        hirer_id: hirerId,
        skill_required: skillRequired,
        city: city || '',
        locality: locality || '',
        amount: amount || 0,
        status: 'open',
        urgency: urgency || 'now',
        duration: duration || 'TBD',
      })
      .select()
      .single();

    if (error) {
      console.error('[jobs POST error]', error);
      return NextResponse.json(
        { success: false, error: 'Failed to post job' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      { success: true, data: job, message: "Job posted successfully." },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid request body" },
      { status: 400 }
    );
  }
}
