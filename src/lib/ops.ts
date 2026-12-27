import {NextResponse} from "next/server";
import {getUserFromRequest} from "@/lib/auth";
import {getSupabase} from "@/lib/supabase";
export const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
export const reply=(error:string,status:number)=>NextResponse.json({success:false,error},{status});
export const ok=(data:unknown)=>NextResponse.json({success:true,data},{headers:{"Cache-Control":"private, no-store"}});
export const unavailable=()=>reply("Operations service unavailable. Please retry.",503);
export async function requireAdmin(cookies:Parameters<typeof getUserFromRequest>[0]){
 const user=await getUserFromRequest(cookies);
 if(!user)return {error:reply("Sign in required",401)} as const;
 if(!Number.isFinite(user.iat)||Date.now()/1000-user.iat>12*3600)return {error:reply("Sign in again to access founder operations",401)} as const;
 const {data,error}=await getSupabase().from("ops_admin_members").select("user_id").eq("user_id",user.sub).maybeSingle();
 if(error)return {error:unavailable()} as const;
 if(!data)return {error:reply("Founder access required",403)} as const;
 return {user} as const;
}
export function rpcResult(data:unknown,error:unknown){
 if(error||!data||typeof data!=="object")return unavailable();
 const v=data as Record<string,unknown>;
 if(v.error){
  const statuses:Record<string,[string,number]>={invalid:["Invalid request",400],forbidden:["Access denied",403],missing:["Record not found",404],conflict:["Record changed or request ID conflict. Refresh before retrying.",409],rate_limit:["Daily support limit reached. Try again later.",429]};
  const entry=statuses[String(v.error)];return entry?reply(entry[0],entry[1]):unavailable();
 }
 return ok(data);
}
export function pageOffset(req:{url:string}){
 const p=Number(new URL(req.url).searchParams.get("offset")||0);return Number.isInteger(p)&&p>=0&&p<=100000?p:0;
}
