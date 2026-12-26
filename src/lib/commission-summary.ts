// Canonical ledger summary. The current server alert threshold is ₹200.
export const COMMISSION_BLOCK_THRESHOLD=200;
export type CommissionRecord={id:string;worker_id:string;booking_id:string;amount:number|string;job_amount?:number|string|null;status:string;created_at:string;paid_at?:string|null};
export function summarizeCommissions(records:CommissionRecord[]){
 const sum=(status:string)=>records.filter(r=>r.status===status).reduce((total,r)=>total+Number(r.amount||0),0);
 const totalPaid=sum("paid"),totalPending=sum("pending");
 return {totalPaid,totalPending,totalCommission:totalPaid+totalPending,totalJobs:records.length,isBlocked:totalPending>=COMMISSION_BLOCK_THRESHOLD,blockThreshold:COMMISSION_BLOCK_THRESHOLD};
}
