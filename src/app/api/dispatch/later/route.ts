import { NextRequest, NextResponse } from "next/server";
import { POST as createRequest } from "@/app/api/jobs/create/route";

// Scheduled requests need worker acceptance too. No deposit is taken on request.
export async function POST(req:NextRequest) {
  const body = await req.clone().json().catch(()=>null);
  if (!body?.workerId || !body.scheduledFor || typeof body.address!=="string" || !body.address.trim()) {
    return NextResponse.json({success:false,error:"Select a worker, service address and time."},{status:400});
  }
  return createRequest(req);
}
