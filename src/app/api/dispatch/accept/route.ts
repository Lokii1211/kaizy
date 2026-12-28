import {NextRequest,NextResponse} from "next/server";
import {POST as accept} from "@/app/api/jobs/accept/route";
export async function POST(req:NextRequest){
 const result=await accept(req);const j=await result.json();
 if(!result.ok||!j.success)return NextResponse.json(j,{status:result.status});
 return NextResponse.json({...j,bookingId:j.data.bookingId,jobId:j.data.jobId});
}
