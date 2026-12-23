import { NextResponse } from "next/server";
export async function POST(){
  return NextResponse.json({success:false,error:"Use the booking quote flow."},{status:410});
}
