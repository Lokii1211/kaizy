import {redirect} from "next/navigation";
export default async function Job({params}:{params:Promise<{bookingId:string}>}){
  const {bookingId}=await params;
  redirect("/active-job?bookingId="+encodeURIComponent(bookingId));
}
