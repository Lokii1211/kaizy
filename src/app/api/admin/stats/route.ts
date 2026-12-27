import {NextRequest} from "next/server";
import {getSupabase} from "@/lib/supabase";
import {requireAdmin,rpcResult,unavailable} from "@/lib/ops";
export async function GET(req:NextRequest){
 try{
  const gate=await requireAdmin(req.cookies);if(gate.error)return gate.error;
  const {data,error}=await getSupabase().rpc("kaizy_ops_overview",{p_actor:gate.user.sub});
  return rpcResult(data,error);
 }catch{return unavailable();}
}
