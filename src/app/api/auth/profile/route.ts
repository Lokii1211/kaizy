import { NextResponse, NextRequest } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getUserFromRequest } from "@/lib/auth";

// ═══════════════════════════════════════════════════════
// POST /api/auth/profile
// Updates hirer / worker profile, saves locations, completes onboarding
// ═══════════════════════════════════════════════════════

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const {
      name,
      profile_photo,
      onboarding_complete,
      preferred_services,
      location_type,
      address,
      landmark,
      lat,
      lng,
      label,
      emergency_preference,
      notify_nearby,
      availability_days,
      available_from,
      available_to,
      night_available,
    } = body;

    const jwt = await getUserFromRequest(request.cookies);
    if (!jwt?.sub) {
      return NextResponse.json({ success: false, error: "Not authenticated" }, { status: 401 });
    }
    if(name!==undefined && (typeof name!=="string" || !name.trim() || name.trim().length>100))return NextResponse.json({success:false,error:"Enter a valid name"},{status:400});
    if(address && ((lat!=null || lng!=null) && (lat==null || lng==null || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng)) || Math.abs(Number(lat))>90 || Math.abs(Number(lng))>180)))return NextResponse.json({success:false,error:"Invalid location"},{status:400});
    if(availability_days!==undefined && (!Array.isArray(availability_days) || !availability_days.length || availability_days.some(d=>typeof d!=="string" || !/^(mon|tue|wed|thu|fri|sat|sun)$/i.test(d))))return NextResponse.json({success:false,error:"Choose work days"},{status:400});
    const userId = jwt.sub;
    const supabase = getSupabase();

    // 1. Update user profile fields
    const updateData: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (body.language && typeof body.language === "string") updateData.language = body.language;
    if (body.notification_prefs && typeof body.notification_prefs === "object") updateData.notification_prefs = body.notification_prefs;
    if (name !== undefined) updateData.name = name.trim();
    if (profile_photo !== undefined) updateData.profile_photo = profile_photo;
    if (onboarding_complete !== undefined) updateData.onboarding_complete = onboarding_complete;
    if (preferred_services !== undefined) updateData.preferred_services = preferred_services;
    if (emergency_preference !== undefined) updateData.emergency_preference = emergency_preference;
    if (notify_nearby !== undefined) updateData.notify_nearby = notify_nearby;

    if (Object.keys(updateData).length > 1) {
      const { error: userError } = await supabase.from("users").update(updateData).eq("id", userId);
      if (userError) {
        return NextResponse.json({success:false, error:"Unable to save user"}, {status:503});
      }
    }

    // 2. Save address to saved_locations table if provided
    if (address) {
      const locationLabel = label || "Home";
      const { error: locError } = await supabase.from("saved_locations").upsert(
        {
          user_id: userId,
          label: locationLabel,
          address: address,
          landmark: landmark || "",
          latitude: lat!=null ? Number(lat) : null,
          longitude: lng!=null ? Number(lng) : null,
          is_primary: true,
          is_default: true,
        },
        { onConflict: "user_id,label" }
      );
      if (locError) {
        return NextResponse.json({success:false, error:"Unable to save location"}, {status:503});
      }
    }

    // 3. Update worker schedule if provided
    if (availability_days || available_from || available_to || night_available !== undefined) {
      const scheduleData: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (availability_days) scheduleData.availability_days = availability_days.map((d:string)=>d.toLowerCase());
      if (available_from) scheduleData.available_from = available_from;
      if (available_to) scheduleData.available_to = available_to;
      if (night_available !== undefined) scheduleData.night_available = night_available;

      const {data: saved, error} = await supabase.from("worker_profiles").update(scheduleData).eq("id", userId).select("id").maybeSingle();
      if (error || !saved) return NextResponse.json({success:false,error:"Unable to save schedule"}, {status:503});
    }

    return NextResponse.json({
      success: true,
      message: "Profile updated successfully",
      data: {
        userId,
        name,
        profile_photo,
        onboarding_complete,
      },
    });
  } catch (error) {
    console.error("[profile update exception]", error);
    return NextResponse.json({ success: false, error: "Server error" }, { status: 500 });
  }
}
