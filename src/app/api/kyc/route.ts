import {NextRequest,NextResponse} from "next/server";
import {getUserFromRequest} from "@/lib/auth";

// No verified provider integration exists. Never accept identity documents
// or mark a profile verified on a simulated, failed or unauthenticated check.
export async function POST(req:NextRequest){
 const user=await getUserFromRequest(req.cookies);
 if(!user)return NextResponse.json({success:false,error:"Sign in required"},{status:401});
 if(user.userType!=="worker")return NextResponse.json({success:false,error:"Worker account required"},{status:403});
 return NextResponse.json({success:false,error:"Identity verification is not available yet. Do not submit identity documents."},{status:501});
}
