import {NextRequest} from "next/server";
import {requireAdmin,ok,unavailable} from "@/lib/ops";
export async function GET(req:NextRequest){try{const gate=await requireAdmin(req.cookies);return gate.error||ok({admin:true});}catch{return unavailable();}}
