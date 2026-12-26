export const activeStatuses = ["pending","scheduled","matched","accepted","en_route","arrived","quote_sent","quote_rejected","in_progress"] as const;
export const completedStatuses = ["completed","confirmed","paid"] as const;
export const cancelledStatuses = ["cancelled","refunded"] as const;
const labels: Record<string,[string,string]> = {
 pending:["Searching","தேடுகிறது"], scheduled:["Scheduled","முன்பதிவு"], matched:["Matched","பணியாளர் கிடைத்தார்"],
 accepted:["Accepted","ஏற்கப்பட்டது"], en_route:["On the way","வழியில்"], arrived:["Arrived","வந்துவிட்டார்"],
 quote_sent:["Quote ready","விலை மதிப்பீடு"], quote_rejected:["Quote declined","விலை நிராகரிப்பு"],
 in_progress:["In progress","வேலை நடைபெறுகிறது"], completed:["Completed","முடிந்தது"], confirmed:["Confirmed","உறுதி செய்யப்பட்டது"],
 paid:["Paid","பணம் செலுத்தப்பட்டது"], cancelled:["Cancelled","ரத்து"], refunded:["Refunded","பணம் திருப்பப்பட்டது"],
};
export type BookingFilter = "all"|"active"|"completed"|"cancelled";
export function matchesBooking(status:string, filter:BookingFilter) {
 return filter==="all" || (filter==="active"?activeStatuses:filter==="completed"?completedStatuses:cancelledStatuses).some(v=>v===status);
}
export function bookingStatusLabel(status:string, tamil:boolean) {
 return labels[status]?.[tamil?1:0] || (tamil?"நிலை தெரியவில்லை":"Unknown status");
}
export function bookingAction(id:string,status:string,worker:boolean) {
 const query="?bookingId="+encodeURIComponent(id);
 if(matchesBooking(status,"completed"))return "/kaizypay"+query;
 if(matchesBooking(status,"active"))return (worker?"/active-job":"/tracking")+query;
 return null;
}
export function bookingDate(date:string|null|undefined,tamil:boolean) {
 if(!date || !Number.isFinite(Date.parse(date)))return "—";
 return new Intl.DateTimeFormat(tamil?"ta-IN":"en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"}).format(new Date(date))+" IST";
}
