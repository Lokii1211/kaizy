import {redirect} from "next/navigation";
export default async function ReviewPage({searchParams}:{searchParams:Promise<{bookingId?:string}>}){
  const {bookingId}=await searchParams;
  redirect(bookingId?"/booking/review?bookingId="+encodeURIComponent(bookingId):"/my-bookings");
}
