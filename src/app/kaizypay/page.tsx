"use client";
import Link from "next/link";
import {useEffect,useState,useRef,Suspense} from "react";
import {useSearchParams} from "next/navigation";
import {useAuth} from "@/stores/AuthStore";
import {useI18n} from "@/components/I18nProvider";
import {ShieldCheck} from "lucide-react";

type Invoice={id:string;hirer_id:string;status:string;total_amount:number;payment_status:string;worker_name:string;checkout_mode:string|null;job?:{trade:string}};
type Result={razorpay_order_id:string;razorpay_payment_id:string;razorpay_signature:string};
type Provider=new(options:Record<string,unknown>)=>{open:()=>void};
async function request(path:string,body?:unknown){
  const res=await fetch(path,{cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  const json=await res.json();
  if(!res.ok || !json.success)throw Error(json.error || "Cannot confirm. Check My bookings.");
  return json.data;
}
function InvoicePage(){
  const params=useSearchParams();
  const id=params.get("bookingId") || params.get("id");
  const {user}=useAuth();
  const {locale}=useI18n();
  const t=(en:string,ta:string)=>locale==="ta"?ta:en;
  const [row,setRow]=useState<Invoice|null>(null);
  const [mode,setMode]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const paymentInFlight=useRef(false);
  const [reload,refresh]=useState(0);
  useEffect(()=>{
    if(!id){setError("Select a booking from My bookings.");return;}
    let active=true;
    setRow(null);
    Promise.all([request("/api/bookings/status?id="+encodeURIComponent(id)),request("/api/payments/mode")])
      .then(([invoice,config])=>{if(active){setRow(invoice);setMode(config.mode);setError("");}})
      .catch(()=>{if(active)setError("Unable to load this invoice. Check My bookings.");});
    return ()=>{active=false;};
  },[id,reload]);
  const payer=user?.id===row?.hirer_id;
  const settled=row?.payment_status==="captured" || row?.payment_status==="released";
  const test=["dummy","test"].includes(row?.checkout_mode || mode);
  const cash=row?.checkout_mode==="cash";
  const amount=Number(row?.total_amount);
  const payable=row && row.status==="completed" && amount>0 && ["pending","order_created","failed"].includes(row.payment_status);
  function fail(e:unknown){
    paymentInFlight.current=false;setBusy(false);
    setError(e instanceof Error?e.message:"Check your payment status before retrying.");
  }
  async function pay(method:"cash"|"online"){
    if(!row || busy || paymentInFlight.current)return;
    paymentInFlight.current=true;
    setBusy(true);setError("");
    const bookingId=row.id;
    try{
      if(method==="cash"){
        await request("/api/payments",{bookingId,action:payer?"request_cash":"confirm_cash"});
        paymentInFlight.current=false;setBusy(false);refresh(n=>n+1);return;
      }
      const Provider=(window as Window & {Razorpay?:Provider}).Razorpay;
      if(!Provider && mode!=="dummy")throw Error("Checkout is loading. Please retry in a moment.");
      const order=await request("/api/payments/create-order",{bookingId});
      if(order.amount!==Math.round(amount*100)||order.mode!==mode)throw Error("Invoice changed. Refresh before paying.");
      const verify=async (r:Result)=>{
        try{
          await request("/api/payments/verify",{bookingId,orderId:r.razorpay_order_id,paymentId:r.razorpay_payment_id,signature:r.razorpay_signature});
          paymentInFlight.current=false;setBusy(false);refresh(n=>n+1);
        }catch(e){fail(e);}
      };
      if(mode==="dummy" && order.dummyPayment){
        await verify({razorpay_order_id:order.orderId,razorpay_payment_id:order.dummyPayment.paymentId,razorpay_signature:order.dummyPayment.signature});return;
      }
      if(!Provider || !order.keyId || !order.orderId)throw Error("Checkout unavailable.");
      new Provider({key:order.keyId,amount:order.amount,currency:order.currency,order_id:order.orderId,name:"Kaizy",
        handler:verify,modal:{ondismiss:()=>{paymentInFlight.current=false;setBusy(false);refresh(n=>n+1);}}}).open();
    }catch(e){fail(e);}
  }
  return <section className="kaizy-workspace p-6 pb-28 space-y-5" style={{color:"var(--text-1)"}}>
    <Link className="block py-3" href="/my-bookings">← {t("My bookings","என் பதிவுகள்")}</Link>
    <ShieldCheck size={40} color="var(--brand)"/>
    <h1 className="text-2xl font-bold">{t("Payment details","கட்டண விவரம்")}</h1>
    {error&&<p role="alert">{error}</p>}
    {!row&&!error&&<p>…</p>}
    {row&&<>
      <div className="border rounded-2xl p-5 space-y-2">
        <p className="capitalize">{row.worker_name} · {row.job?.trade?.replaceAll("_"," ")}</p>
        <p className="text-sm">#{row.id.slice(0,8)}</p>
        <p className="text-3xl font-black">{amount>0?"₹"+amount.toLocaleString("en-IN"):"—"}</p>
        <p>{row.payment_status?.replaceAll("_"," ")}</p>
      </div>
      {test&&<p className="bg-amber-100 text-amber-950 p-4 rounded-xl font-bold">{t("Test checkout. No real money moves.","சோதனை கட்டணம். உண்மையான பணம் செலுத்தப்படாது.")}</p>}
      {settled?<p role="status">{test?t("Test payment verified","சோதனை கட்டணம் சரிபார்க்கப்பட்டது"):cash?t("Cash receipt confirmed","ரொக்கம் பெறப்பட்டது"):t("Payment captured","கட்டணம் பெறப்பட்டது")}</p>:
      !payable?<p>{t("No payment due here.","இங்கு கட்டணம் செலுத்த வேண்டியதில்லை.")}</p>:
      cash&&payer?<p>Waiting for the worker to confirm receipt.</p>:
      <>
        {payer&&!cash&&mode!=="unconfigured"&&<button disabled={busy} className="w-full rounded-xl p-4 font-bold text-white" style={{background:"var(--gradient-cta)"}} onClick={()=>pay("online")}>{busy?"…":test?"Open test checkout":"Pay with Razorpay"}</button>}
        {mode==="live"&&((payer&&!row.checkout_mode)||(!payer&&cash))&&<button disabled={busy} className="w-full border rounded-xl p-4" onClick={()=>pay("cash")}>{payer?"I handed the worker cash":"I received this cash amount"}</button>}
        {!payer&&!cash&&<p>Awaiting customer payment</p>}
        {mode==="unconfigured"&&<p>Online payments unavailable.</p>}
      </>}
      {settled&&!payer&&<Link className="block underline" href={"/worker/review-hirer/"+row.id}>Review customer</Link>}
      {settled&&payer&&<Link className="block underline" href={"/hirer/review/"+row.id}>Leave a review</Link>}
    </>}
    <button className="underline py-3" disabled={busy} onClick={()=>refresh(n=>n+1)}>Refresh status</button>
  </section>;
}
export default function Page(){return <Suspense fallback={<p>…</p>}><InvoicePage/></Suspense>;}
