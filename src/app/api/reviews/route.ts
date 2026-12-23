import { NextResponse, NextRequest } from "next/server";
import { supabaseAdmin as db } from "@/lib/supabase";
import { rateLimits, getClientIP } from "@/lib/rateLimit";
import { getUserFromRequest } from "@/lib/auth";

const fail=(error:string,status:number)=>NextResponse.json({success:false,error},{status});
export async function GET(request:NextRequest){
  const params=new URL(request.url).searchParams;
  const worker=params.get("workerId");
  if(!worker)return fail("Worker required",400);
  const {data,error}=await db.from("reviews").select("id,rating,comment,tags,created_at")
    .eq("worker_id",worker).eq("is_visible",true).order("created_at",{ascending:false}).limit(20);
  if(error)return fail("Cannot load reviews",503);
  return NextResponse.json({success:true,data});
}
export async function POST(request:NextRequest){
  const user=await getUserFromRequest(request.cookies);
  if(!user || user.userType!=="hirer")return fail("Customer account required",403);
  if(!rateLimits.api(getClientIP(request.headers)).allowed)return fail("Try again later",429);
  const body=await request.json().catch(()=>null);
  if(!body?.booking_id || !Number.isInteger(body.rating) || body.rating<1 || body.rating>5)return fail("Booking and rating required",400);
  const {data:booking,error:lookup}=await db.from("bookings").select("id,worker_id,status,checkout_mode,payment_status")
    .eq("id",body.booking_id).eq("hirer_id",user.sub).maybeSingle();
  if(lookup)return fail("Could not verify booking",503);
  if(!booking?.worker_id || !["captured","released"].includes(booking.payment_status) || !["completed","confirmed","paid"].includes(booking.status))return fail("Completed booking required",409);
  const tags=(v:unknown)=>Array.isArray(v)?v.filter(s=>typeof s==="string" && s.length<=60).slice(0,10):[];
  const visible=!["test","dummy"].includes(booking.checkout_mode);
  const {error}=await db.from("reviews").insert({booking_id:booking.id,reviewer_id:user.sub,worker_id:booking.worker_id,
    rating:body.rating,comment:typeof body.comment==="string"?body.comment.trim().slice(0,1500):null,
    tags:tags(body.tags),positive_tags:tags(body.positive_tags),negative_tags:tags(body.negative_tags),is_visible:visible});
  if(error)return error.code==="23505"?fail("Review already submitted",409):fail("Could not save review",503);
  return NextResponse.json({success:true,visible});
}
