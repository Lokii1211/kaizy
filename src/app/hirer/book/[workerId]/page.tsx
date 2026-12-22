import { redirect } from "next/navigation";

// Keep deep links on the same scheduling and address confirmation path.
export default async function Schedule({params}:{params:Promise<{workerId:string}>}) {
  const {workerId}=await params;
  redirect("/worker/"+encodeURIComponent(workerId)+"?schedule=1");
}
