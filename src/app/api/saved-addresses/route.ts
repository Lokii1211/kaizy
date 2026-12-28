import {NextRequest,NextResponse} from "next/server";
import {getUserFromRequest} from "@/lib/auth";
import {getSupabase} from "@/lib/supabase";
import {uuid} from "@/lib/ops";
const fields="id,label,address,landmark,latitude,longitude,is_default,created_at";
const fail=(error:string,status:number)=>NextResponse.json({success:false,error},{status});
const ok=(data:unknown)=>NextResponse.json({success:true,data},{headers:{"Cache-Control":"private, no-store"}});
export async function GET(req:NextRequest){
 try{const user=await getUserFromRequest(req.cookies);if(!user)return fail("Sign in required",401);
 const {data,error}=await getSupabase().from("saved_locations").select(fields).eq("user_id",user.sub).order("created_at",{ascending:false});return error?fail("Addresses unavailable",503):ok(data);
 }catch{return fail("Addresses unavailable",503);}
}
export async function POST(req:NextRequest){
 try{const user=await getUserFromRequest(req.cookies);if(!user)return fail("Sign in required",401);
 const b=await req.json(),label=typeof b.label==="string"?b.label.trim():"",address=typeof b.address==="string"?b.address.trim():"",landmark=typeof b.landmark==="string"?b.landmark.trim():"";
 if(!label||label.length>60||!address||address.length>500||landmark.length>150)return fail("Invalid address",400);
 const hasCoordinates=b.latitude!=null||b.longitude!=null;
 if(hasCoordinates&&(typeof b.latitude!=="number"||typeof b.longitude!=="number"||!Number.isFinite(b.latitude)||!Number.isFinite(b.longitude)||Math.abs(b.latitude)>90||Math.abs(b.longitude)>180))return fail("Invalid location",400);
 if(b.id!=null&&!uuid(b.id))return fail("Invalid address",400);
 const values={label,address,landmark,latitude:hasCoordinates?b.latitude:null,longitude:hasCoordinates?b.longitude:null};
 const db=getSupabase().from("saved_locations");
 const query=b.id?db.update(values).eq("id",b.id).eq("user_id",user.sub):db.insert({...values,user_id:user.sub});
 const {data,error}=await query.select(fields).maybeSingle();
 if(error)return fail(error.code==="23505"?"Address label already exists":"Could not save address",error.code==="23505"?409:503);
 return data?ok(data):fail("Address not found",404);
 }catch{return fail("Could not save address",503);}
}
export async function DELETE(req:NextRequest){
 try{const user=await getUserFromRequest(req.cookies);if(!user)return fail("Sign in required",401);
 const id=new URL(req.url).searchParams.get("id");if(!uuid(id))return fail("Invalid address",400);
 const {data,error}=await getSupabase().from("saved_locations").delete().eq("id",id).eq("user_id",user.sub).select("id").maybeSingle();
 return error?fail("Could not delete address",503):data?ok(data):fail("Address not found",404);
 }catch{return fail("Could not delete address",503);}
}
export async function PATCH(req:NextRequest){
 try{const user=await getUserFromRequest(req.cookies);if(!user)return fail("Sign in required",401);
 const {id}=await req.json();if(!uuid(id))return fail("Invalid address",400);
 const {data,error}=await getSupabase().rpc("kaizy_set_default_address",{p_user:user.sub,p_address:id});
 if(error)return fail("Could not set default address",503);
 return data===true?ok({id}):fail("Address not found",404);
 }catch{return fail("Could not set default address",503);}
}
