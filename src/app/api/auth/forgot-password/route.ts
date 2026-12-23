import { NextRequest, NextResponse } from 'next/server';
import { createHmac } from 'node:crypto';
import { normalizeEmail, isValidEmail, validatePassword, hashPassword } from '@/lib/password';
import { rateLimits, getClientIP } from '@/lib/rateLimit';
import { getSupabase } from '@/lib/supabase';
import { normalizePhone, generateNumericOtp, sendSMSFallback } from '@/lib/otp';

export async function POST(req: NextRequest) {
  const fail = (error:string,status=400)=>NextResponse.json({success:false,error},{status});
  const secret=process.env.JWT_SECRET;
  if(!secret || !process.env.FAST2SMS_API_KEY) return fail("SMS recovery is unavailable.",503);
  if(!rateLimits.auth("recovery:"+getClientIP(req.headers)).allowed) return fail("Please wait before retrying.",429);
  const body=await req.json().catch(()=>null);
  const phone=normalizePhone(String(body?.phone || ""));
  if(!/^[6-9]\d{9}$/.test(phone)) return fail("Enter the registered 10-digit mobile number.");
  const digest=(code:string)=>createHmac("sha256",secret).update("recovery:"+phone+":"+code).digest("hex");
  try {
    const db=getSupabase();
    if(body.action==="send"){
      const code=generateNumericOtp(6);
      const {data,error}=await db.rpc("request_account_recovery",{p_phone:phone,p_digest:digest(code)});
      if(error) return fail("Recovery is temporarily unavailable.",503);
      if(data && !(await sendSMSFallback(phone,code))) console.warn("Recovery SMS delivery failed");
      return NextResponse.json({success:true});
    }
    const email=normalizeEmail(body.email);
    if(body.action!=="reset" || !isValidEmail(email) || typeof body.code!=="string" || !/^\d{6}$/.test(body.code)) return fail("Enter your email and six-digit code.");
    const invalid=validatePassword(body.password);
    if(invalid)return fail(invalid);
    const {data,error}=await db.rpc("finish_account_recovery",{
      p_phone:phone,p_digest:digest(body.code),p_email:email,p_password_hash:await hashPassword(body.password)
    });
    if(error)return fail("Recovery is temporarily unavailable.",503);
    if(data!==true)return fail("Check your code and email, or request a new code.");
    const response=NextResponse.json({success:true});
    response.cookies.delete("kaizy_token");
    response.cookies.delete("kaizy_role");
    return response;
  } catch {return fail("Recovery is temporarily unavailable.",503);}
}
