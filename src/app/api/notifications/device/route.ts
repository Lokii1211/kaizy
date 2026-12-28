import {NextRequest,NextResponse} from "next/server";
import {getUserFromRequest} from "@/lib/auth";
import {supabaseAdmin} from "@/lib/supabase";
import {parseBrowserSubscription} from "@/lib/push-subscription";
import {pushConfigured,sendPushNotification} from "@/lib/push-server";
import {checkRateLimit} from "@/lib/rateLimit";

export async function POST(req:NextRequest){
  const user=await getUserFromRequest(req.cookies);
  if(!user)return NextResponse.json({success:false,error:"Authentication required"},{status:401});
  try{
    const body=await req.json();
    if(!["status","test"].includes(body.action)||typeof body.endpoint!=="string"||body.endpoint.length>2048)
      return NextResponse.json({success:false,error:"Invalid device request"},{status:400});
    if(!checkRateLimit("device:"+user.sub,15,60000).allowed)return NextResponse.json({success:false,error:"Try again later"},{status:429});
    const {data,error}=await supabaseAdmin.from("users").select("fcm_token").eq("id",user.sub).maybeSingle();
    if(error||!data)return NextResponse.json({success:false,error:"Device status unavailable"},{status:503});
    let stored;
    try{stored=parseBrowserSubscription(JSON.parse(data.fcm_token||"null"));}catch{}
    const registered=Boolean(stored&&stored.endpoint===body.endpoint);
    if(body.action==="status")return NextResponse.json({success:true,configured:pushConfigured(),registered,anotherDevice:Boolean(stored&&!registered)});
    if(!registered)return NextResponse.json({success:false,error:"Enable notifications on this device first"},{status:409});
    if(!checkRateLimit("push-test:"+user.sub,1,60000).allowed)return NextResponse.json({success:false,error:"Wait a minute before testing again"},{status:429});
    const result=await sendPushNotification(user.sub,"Kaizy device test","Your notification test was sent. Open Kaizy to verify.","/settings/notifications",body.endpoint);
    return NextResponse.json({success:result==="accepted",result},{status:result==="accepted"?200:503});
  }catch{return NextResponse.json({success:false,error:"Device check unavailable"},{status:503});}
}
