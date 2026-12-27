import {NextResponse} from "next/server";
// Production schema changes are performed through reviewed migrations, never HTTP.
export async function POST(){return NextResponse.json({success:false,error:"Migration endpoint retired"},{status:410});}
