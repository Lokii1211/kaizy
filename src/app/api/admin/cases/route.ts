import {NextRequest} from "next/server";
import {getSupabase} from "@/lib/supabase";
import {requireAdmin,rpcResult,uuid,reply,ok,unavailable,pageOffset} from "@/lib/ops";
export async function GET(req:NextRequest){
 try{
  const gate=await requireAdmin(req.cookies);if(gate.error)return gate.error;
  const p=new URL(req.url).searchParams,offset=pageOffset(req),status=p.get("status")||"open";
  if(!["open","in_review","resolved","all"].includes(status))return reply("Invalid status",400);
  let q=getSupabase().from("ops_cases").select("id,requester_id,booking_id,category,description,status,response,created_at,updated_at").order("created_at",{ascending:false}).order("id").range(offset,offset+20);
  if(status!=="all")q=q.eq("status",status);
  const {data,error}=await q;if(error)return unavailable();
  return ok({items:(data||[]).slice(0,20),hasMore:(data||[]).length>20});
 }catch{return unavailable();}
}
export async function PATCH(req:NextRequest){
 try{
  const gate=await requireAdmin(req.cookies);if(gate.error)return gate.error;
  const b=await req.json().catch(()=>null);
  if(!b||!uuid(b.id)||!["open","in_review"].includes(b.expected)||!["in_review","resolved"].includes(b.status)||typeof b.note!=="string"||b.note.trim().length<3||b.note.length>2000)return reply("Add a response and choose a valid status",400);
  const {data,error}=await getSupabase().rpc("kaizy_ops_case_decide",{p_actor:gate.user.sub,p_id:b.id,p_expected:b.expected,p_status:b.status,p_note:b.note.trim()});
  return rpcResult(data,error);
 }catch{return unavailable();}
}
