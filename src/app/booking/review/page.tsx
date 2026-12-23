"use client";
import { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import LoadingShell from "@/components/LoadingShell";

const posTags = ["✓ On Time","✓ Good Work","✓ Polite","✓ Clean","✓ Fair Price"];
const negTags = ["✗ Late","✗ Overcharged","✗ Rude","✗ Messy"];

function ReviewContent() {
  const searchParams = useSearchParams();
  const [rating, setRating] = useState(0);
  const [selPos, setSelPos] = useState<number[]>([]);
  const [selNeg, setSelNeg] = useState<number[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Read from query params, fall back to sessionStorage
  const [workerName, setWorkerName] = useState("Worker");
  const [trade, setTrade] = useState("Service");
  const [amount, setAmount] = useState("0");
  const [bookingId, setBookingId] = useState("");
  const [jobId, setJobId] = useState("");
  const [comment, setComment] = useState("");

  const [problem,setProblem]=useState("");
  useEffect(()=>{
    const id=searchParams.get("bookingId");
    if(!id){setProblem("Select a completed booking.");return;}
    let active=true;
    fetch("/api/bookings/status?id="+encodeURIComponent(id),{cache:"no-store"}).then(res=>res.json()).then(({success,data})=>{
      if(!active)return;
      if(!success || !["completed","paid","confirmed"].includes(data.status))throw Error();
      setWorkerName(data.worker_name || "Worker");
      setTrade(data.job?.trade || "Service");
      setAmount(String(data.total_amount || 0));
      setBookingId(data.id);
    }).catch(()=>{if(active)setProblem("Completed booking unavailable.");});
    return ()=>{active=false;};
  },[searchParams]);
  if(problem)return <Link className="block p-6 underline" href="/my-bookings">{problem} My bookings</Link>;
  if(!bookingId)return <LoadingShell/>;

  const workerInitial = workerName.charAt(0).toUpperCase();

  const handleSubmitReview = async () => {
    setSubmitting(true);
    try {
      const response=await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          job_id: jobId || undefined,
          booking_id: bookingId || undefined,
          rating,
          comment: comment.trim() || undefined,
          tags: selPos.map(i => posTags[i]),
          positive_tags: selPos.map(i => posTags[i]),
          negative_tags: selNeg.map(i => negTags[i]),
        }),
      });
      const result=await response.json();
      if(!response.ok || !result.success){setSubmitting(false);alert(result.error || "Review not saved");return;}
    } catch {
      setSubmitting(false);alert("Review not confirmed. Please check your connection.");return;
    }
    setSubmitting(false);
    setSubmitted(true);
  };

  if (submitted) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-8" style={{ background: "var(--bg-app)" }}>
        <div className="w-20 h-20 rounded-full flex items-center justify-center mb-5 animate-bounce-in"
             style={{ background: "var(--success)", boxShadow: "0 8px 32px rgba(0,208,132,0.3)" }}>
          <span className="text-white text-[32px]">✓</span>
        </div>
        <h1 className="text-[24px] font-black" style={{ color: "var(--text-1)" }}>Thank You! 🌟</h1>
        <p className="text-[14px] mt-2 text-center" style={{ color: "var(--text-3)" }}>Your review was saved.</p>
        <Link href="/" className="mt-8 rounded-[14px] px-8 py-4 text-[15px] font-black text-white"
              style={{ background: "var(--brand)", boxShadow: "var(--shadow-brand)" }}>Back to Home</Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-24" style={{ background: "var(--bg-app)" }}>
      <div className="px-4 pt-4 pb-2">
        <h1 className="text-[18px] font-black" style={{ color: "var(--text-1)" }}>How was {workerName.split(" ")[0]}? 🌟</h1>
        <p className="text-[11px] mt-1" style={{ color: "var(--text-3)" }}>Your review helps other customers</p>
      </div>
      <div className="flex items-center gap-3 rounded-[12px] p-3 mx-4 mb-3" style={{ background: "var(--bg-card)", border: "1px solid var(--border-1)" }}>
        <div className="rounded-full flex items-center justify-center text-[18px] font-black text-white shrink-0" style={{ width: 44, height: 44, background: "#8B5CF6" }}>{workerInitial}</div>
        <div><p className="text-[13px] font-extrabold" style={{ color: "var(--text-1)" }}>{workerName}</p>
        <p className="text-[11px]" style={{ color: "var(--text-3)" }}>{trade} · ₹{parseInt(amount).toLocaleString("en-IN")}</p></div>
      </div>
      <div className="flex justify-center gap-2 px-4 py-3 text-[32px]">
        {[1,2,3,4,5].map(s => (<button key={s} aria-label={s+" stars"} aria-pressed={rating===s} onClick={() => setRating(s)} className="active:scale-110">{s <= rating ? "⭐" : "☆"}</button>))}
      </div>
      <div className="px-4">
        <p className="text-[11px] font-bold mb-2" style={{ color: "var(--text-3)" }}>What went well?</p>
        <div className="flex flex-wrap gap-2 mb-3">
          {posTags.map((t,i) => (
            <button key={t} onClick={() => setSelPos(p => p.includes(i) ? p.filter(x => x !== i) : [...p, i])}
                    className="text-[10px] font-bold px-3 py-[5px] rounded-[20px] active:scale-95"
                    style={{ background: selPos.includes(i) ? "var(--success)" : "var(--success-tint)", color: selPos.includes(i) ? "#fff" : "var(--success)", border: "1px solid var(--success)" }}>{t}</button>
          ))}
        </div>
        <p className="text-[11px] font-bold mb-2 mt-3" style={{ color: "var(--text-3)" }}>Any issues?</p>
        <div className="flex flex-wrap gap-2">
          {negTags.map((t,i) => (
            <button key={t} onClick={() => setSelNeg(p => p.includes(i) ? p.filter(x => x !== i) : [...p, i])}
                    className="text-[10px] font-bold px-3 py-[5px] rounded-[20px] active:scale-95"
                    style={{ background: selNeg.includes(i) ? "var(--danger)" : "var(--danger-tint)", color: selNeg.includes(i) ? "#fff" : "var(--danger)", border: "1px solid var(--danger)" }}>{t}</button>
          ))}
        </div>
      </div>
      <div className="mx-4 mt-3">
        <textarea
          value={comment}
          onChange={e => setComment(e.target.value)}
          placeholder="Tell us more about your experience (optional)..."
          rows={2}
          className="w-full rounded-[12px] p-3 text-[12px] resize-none outline-none"
          style={{ background: "var(--bg-card)", color: "var(--text-1)", border: "1px solid var(--border-1)" }}
        />
      </div>
      <div className="mx-4 mt-3">
        <button onClick={handleSubmitReview} disabled={submitting || !rating}
                className="w-full rounded-[12px] py-[14px] text-center active:scale-[0.98] disabled:opacity-60"
                style={{ background: "var(--brand)", boxShadow: "var(--shadow-brand)" }}>
          <p className="text-[13px] font-black text-white">{submitting ? "Submitting..." : "Submit review"}</p>
          <p className="text-[10px] mt-[3px]" style={{ color: "rgba(255,255,255,0.6)" }}>Your rating is separate from payment.</p>
        </button>
      </div>
    </div>
  );
}

export default function ReviewPage() {
  return (
    <Suspense fallback={<LoadingShell />}>
      <ReviewContent />
    </Suspense>
  );
}
