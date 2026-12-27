import {NextRequest} from "next/server";
import {getSupabase} from "@/lib/supabase";
import {requireAdmin,ok,unavailable,pageOffset,reply,uuid,rpcResult} from "@/lib/ops";
export async function GET(req:NextRequest){
 try{
  const gate=await requireAdmin(req.cookies);if(gate.error)return gate.error;
  const offset=pageOffset(req),city=new URL(req.url).searchParams.get("city");
  if(city&&city.length>100)return reply("Invalid city",400);
  const db=getSupabase();
  let query=db.from("worker_profiles").select("id,trade_primary,is_online,is_available,total_jobs,verification_lvl,aadhaar_verified,cert_verified,users!inner(name,city,is_active),ops_worker_reviews(status,note,reviewed_at)").eq("users.is_active",true).order("id").range(offset,offset+20);
  if(city)query=query.eq("users.city",city);
  const {data,error}=await query;if(error)return unavailable();
  return ok({items:(data||[]).slice(0,20),hasMore:(data||[]).length>20});
 }catch{return unavailable();}
}
export async function PATCH(req:NextRequest){
 try{
  const gate=await requireAdmin(req.cookies);if(gate.error)return gate.error;
  const b=await req.json().catch(()=>null);
  if(!b||!uuid(b.id)||!["unreviewed","reviewed","needs_follow_up"].includes(b.expected)||!["reviewed","needs_follow_up"].includes(b.status)||typeof b.note!=="string"||b.note.trim().length<3||b.note.length>2000)return reply("Add a review note and choose a valid status",400);
  const {data,error}=await getSupabase().rpc("kaizy_ops_worker_review",{p_actor:gate.user.sub,p_worker:b.id,p_expected:b.expected,p_status:b.status,p_note:b.note.trim()});
  return rpcResult(data,error);
 }catch{return unavailable();}
}
