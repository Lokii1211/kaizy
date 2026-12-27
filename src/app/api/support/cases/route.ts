import {NextRequest} from "next/server";
import {getUserFromRequest} from "@/lib/auth";
import {getSupabase} from "@/lib/supabase";
import {uuid,reply,ok,rpcResult,unavailable,pageOffset} from "@/lib/ops";
const categories=["quality","incomplete","noshow","overcharge","damage","other","bug"];
export async function GET(req:NextRequest){
 try{
  const user=await getUserFromRequest(req.cookies);if(!user)return reply("Sign in required",401);
  const offset=pageOffset(req);
  const {data,error}=await getSupabase().from("ops_cases").select("id,booking_id,category,description,status,response,created_at,updated_at").eq("requester_id",user.sub).order("created_at",{ascending:false}).order("id").range(offset,offset+20);
  if(error)return unavailable();return ok({items:(data||[]).slice(0,20),hasMore:(data||[]).length>20});
 }catch{return unavailable();}
}
export async function POST(req:NextRequest){
 try{
  const user=await getUserFromRequest(req.cookies);if(!user)return reply("Sign in required",401);
  const b=await req.json().catch(()=>null);
  if(!b||!uuid(b.requestId)||!categories.includes(b.category)||typeof b.description!=="string"||b.description.trim().length<10||b.description.length>4000||(b.bookingId!=null&&!uuid(b.bookingId))||(b.category!=="bug"&&!uuid(b.bookingId)))return reply("Valid case details required",400);
  const {data,error}=await getSupabase().rpc("kaizy_ops_create_case",{p_actor:user.sub,p_id:b.requestId,p_booking:b.bookingId||null,p_category:b.category,p_description:b.description.trim()});
  return rpcResult(data,error);
 }catch{return unavailable();}
}
