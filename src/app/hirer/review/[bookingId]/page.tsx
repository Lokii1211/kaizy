import {redirect} from "next/navigation";
export default async function Review({params}:{params:Promise<{bookingId:string}>}){
  const {bookingId}=await params;
  redirect("/booking/review?bookingId="+encodeURIComponent(bookingId));
}
