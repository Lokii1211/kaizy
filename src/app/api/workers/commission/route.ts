import { NextResponse, NextRequest } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getUserFromRequest } from "@/lib/auth";
import {summarizeCommissions} from "@/lib/commission-summary";
export async function GET(request:NextRequest){
 try{
  const user=await getUserFromRequest(request.cookies);
  if(!user)return NextResponse.json({success:false,error:"Sign in required"},{status:401});
  if(user.userType!=="worker")return NextResponse.json({success:false,error:"Workers only"},{status:403});
  const {data,error}=await getSupabase().from("commissions").select("id,worker_id,booking_id,amount,job_amount,status,created_at,paid_at").eq("worker_id",user.sub).order("created_at",{ascending:false});
  if(error)return NextResponse.json({success:false,error:"Commission ledger unavailable"},{status:503});
  const summary=summarizeCommissions(data||[]);
  const entries=(data||[]).slice(0,50).map(c=>({id:c.id,job_id:c.booking_id,date:new Date(c.created_at).toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata",day:"numeric",month:"short",year:"numeric"}),job_amount:Number(c.job_amount||0),commission:Number(c.amount||0),status:c.status}));
  return NextResponse.json({success:true,data:{pending_amount:summary.totalPending,paid_amount:summary.totalPaid,total_jobs:summary.totalJobs,is_blocked:summary.isBlocked,block_threshold:summary.blockThreshold,entries}});
 }catch{return NextResponse.json({success:false,error:"Commission ledger unavailable"},{status:503});}
}
export async function POST(request:NextRequest){
 const user=await getUserFromRequest(request.cookies);
 if(!user)return NextResponse.json({success:false,error:"Sign in required"},{status:401});
 if(user.userType!=="worker")return NextResponse.json({success:false,error:"Workers only"},{status:403});
 return NextResponse.json({success:false,error:"Verified commission payment is not available yet"},{status:501});
}
