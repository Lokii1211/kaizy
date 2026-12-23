import { NextResponse } from "next/server";
// Retired client-supplied lifecycle and payment writes.
export async function PATCH(){
  return NextResponse.json({success:false,error:"Use the booking status or verified checkout flow."},{status:410});
}
