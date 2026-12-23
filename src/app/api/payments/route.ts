import {NextRequest,NextResponse} from "next/server";
import {getSupabase} from "@/lib/supabase";
import {getUserFromRequest} from "@/lib/auth";
import {getRazorpayMode} from "@/lib/razorpay";

// Cash requires two distinct acknowledgements. A payment link, amount or client flag cannot settle an invoice.
export async function POST(request:NextRequest){
  const fail=(error:string,status:number)=>NextResponse.json({success:false,error},{status});
  const user=await getUserFromRequest(request.cookies);
  if(!user)return fail("Sign in required",401);
  const body=await request.json().catch(()=>null);
  if(!body?.bookingId || !["request_cash","confirm_cash"].includes(body.action))return fail("Unsupported action",400);
  const db=getSupabase();
  const {data:row,error}=await db.from("bookings").select("id,status,worker_id,hirer_id,total_amount,payment_status,checkout_mode,cash_requested_at,razorpay_order_id").eq("id",body.bookingId).maybeSingle();
  if(error)return fail("Payment status unavailable",503);
  if(!row)return fail("Booking not found",404);
  const confirm=body.action==="confirm_cash";
  if(row.hirer_id===row.worker_id || (confirm?row.worker_id:row.hirer_id)!==user.sub)return fail("Only the assigned party can confirm",403);
  if(getRazorpayMode()!=="live")return fail("Cash settlement is disabled during test checkout",409);
  if(row.status!=="completed" || !(Number(row.total_amount)>0) || row.payment_status!=="pending" || row.razorpay_order_id ||
    (confirm?row.checkout_mode!=="cash" || !row.cash_requested_at:row.checkout_mode!==null))return fail("Check the booking payment status",409);
  const now=new Date().toISOString();
  const write=db.from("bookings").update(confirm?{cash_confirmed_at:now,payment_status:"captured"}:{cash_requested_at:now,checkout_mode:"cash"})
    .eq("id",row.id).eq("status","completed").eq("payment_status","pending").eq("total_amount",row.total_amount).is("razorpay_order_id",null);
  const result=await (confirm?write.eq("checkout_mode","cash").eq("cash_requested_at",row.cash_requested_at):write.is("checkout_mode",null)).select("id").maybeSingle();
  if(result.error || !result.data)return fail("Payment changed. Refresh the booking.",409);
  return NextResponse.json({success:true,confirmed:confirm});
}
