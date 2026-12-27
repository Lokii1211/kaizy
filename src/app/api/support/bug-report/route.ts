import {NextRequest} from "next/server";
import {getSupabase} from "@/lib/supabase";
import {getUserFromRequest} from "@/lib/auth";
import {reply,rpcResult,unavailable} from "@/lib/ops";
export async function POST(req:NextRequest){
 try{
  const user=await getUserFromRequest(req.cookies);if(!user)return reply("Sign in required",401);
  const body=await req.json().catch(()=>null);
  if(!body||typeof body.description!=="string"||body.description.trim().length<10||body.description.length>3800)return reply("Describe the issue in at least 10 characters",400);
  const category=typeof body.category==="string"?body.category.slice(0,100):"General";
  const {data,error}=await getSupabase().rpc("kaizy_ops_create_case",{p_actor:user.sub,p_id:crypto.randomUUID(),p_booking:null,p_category:"bug",p_description:category+": "+body.description.trim()});
  return rpcResult(data,error);
 }catch{return unavailable();}
}
