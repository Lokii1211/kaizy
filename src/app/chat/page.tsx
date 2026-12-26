"use client";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import {useI18n} from "@/components/I18nProvider";
import { useRouter } from "next/navigation";
import { useTheme } from "@/stores/ThemeStore";
import { useAuth } from "@/stores/AuthStore";

import { ChatSkeleton } from "@/components/Skeletons";
import UserAvatar from "@/components/UserAvatar";

// ============================================================
// REAL-TIME CHAT — Supabase Realtime subscriptions
// ============================================================

interface Message {
  id: string; booking_id: string; sender_id: string;
  content: string; message_type: string; is_read: boolean;
  created_at: string;
}

const quickReplies = [
  "On my way! 🚶", "5 more minutes", "I've arrived", "Job done ✅",
  "Need more materials", "Can you share location?",
];

export default function ChatPage() {
  const {locale}=useI18n();
  const l=(en:string,ta:string)=>locale==="ta"?ta:en;
  const sendingRef=useRef(false);
  const [sending,setSending]=useState(false);
  const fetchInFlight=useRef(false);
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!authLoading && !user) router.replace("/login");
  }, [user, authLoading, router]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const currentUserId = user?.id || "";
  const workerName = user?.user_type==="worker" ? "Customer" : "Worker";
  const [bookingId,setBookingId]=useState("");
  const [notice,setNotice]=useState("");
  useEffect(()=>{
    const id=new URLSearchParams(window.location.search).get("bookingId");
    if(id){setBookingId(id);return;}
    setLoading(false);
    setNotice("Choose a booking from your job history to open chat.");
  },[]);

  // Fetch messages via API
  const fetchMessages = async () => {
    if(fetchInFlight.current)return;
    fetchInFlight.current=true;
    try {
      const url="/api/chat?limit=100&booking_id="+encodeURIComponent(bookingId);
      const res = await fetch(url);
      const json = await res.json();
      if (!json.success) throw Error(); setMessages(json.data); setNotice(old=>old==="Messages unavailable"?"":old);
    } catch (e) {
      setNotice("Messages unavailable");
    } finally {
      fetchInFlight.current=false;
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!bookingId||!currentUserId) return;
    fetchMessages();
    const refresh=()=>{if(document.visibilityState==="visible"&&navigator.onLine)fetchMessages();};
    const id=setInterval(refresh,5000);
    document.addEventListener("visibilitychange",refresh);
    window.addEventListener("online",refresh);
    return ()=>{clearInterval(id);document.removeEventListener("visibilitychange",refresh);window.removeEventListener("online",refresh);};
  }, [bookingId,currentUserId]);

  // Auto-scroll
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  // Send message
  const sendMessage = async (text?: string) => {
    const content = text || input.trim();
    if (!content || !bookingId || !currentUserId || sendingRef.current) return;
    sendingRef.current=true;setSending(true);

    try {
      const response=await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, senderType: "user", bookingId }),
      });
      if(!response.ok || !(await response.json()).success) throw Error();
      setNotice(""); if(!text)setInput(old=>old.trim()===content?"":old);
      fetchMessages();
    } catch (e) {
      setNotice("Message not sent. Try again.");
    } finally {sendingRef.current=false;setSending(false);}
  };

  const formatTime = (dateStr: string) => {
    return new Date(dateStr).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
  };

  return (
    <div className="kaizy-workspace flex flex-col min-h-[100dvh] pb-24" style={{ background: "var(--bg-app)" }}>
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 glass" style={{ borderBottom: "1px solid var(--border-1)" }}>
        <Link href={user?.user_type==="worker"?"/worker/my-jobs":"/my-bookings"} aria-label="Go back" className="w-8 h-8 rounded-full flex items-center justify-center active:scale-90"
              style={{ background: "var(--bg-elevated)" }}>
          <span className="text-[13px]">←</span>
        </Link>
        <UserAvatar name={workerName} size={36} />
        <div className="flex-1">
          <p className="text-[14px] font-bold" style={{ color: "var(--text-1)" }}>{workerName}</p>
          <div className="flex items-center gap-1">
            <div className="w-1.5 h-1.5 rounded-full online-dot" style={{ background: "var(--success)" }} />
            <p className="text-[10px]" style={{ color: "var(--success)" }}>Booking chat</p>
          </div>
        </div>
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5" style={{ paddingBottom: 140 }}>
        {notice && <p role="alert">{notice}</p>}{loading && <ChatSkeleton />}

        {!loading && !notice && bookingId && messages.length === 0 && (
          <div className="text-center py-12">
            <p className="text-[32px] mb-2">💬</p>
            <p className="text-[13px] font-bold" style={{ color: "var(--text-1)" }}>{l("Start a conversation","உரையாடலைத் தொடங்கவும்")}</p>
            <p className="text-[11px] mt-1" style={{ color: "var(--text-3)" }}>
              {l("Coordinate the visit and share job details.","வருகை நேரம் மற்றும் வேலை விவரங்களைப் பகிரவும்.")}
            </p>
          </div>
        )}

        {messages.map(m => {
          const isMine = m.sender_id === currentUserId;
          return (
            <div key={m.id} className={`flex ${isMine ? "justify-end" : "justify-start"}`}>
              <div className="max-w-[80%] rounded-2xl px-3.5 py-2.5"
                   style={{
                     background: isMine ? "var(--brand)" : "var(--bg-card)",
                     borderBottomRightRadius: isMine ? 4 : 16,
                     borderBottomLeftRadius: isMine ? 16 : 4,
                     border: isMine ? "none" : "1px solid var(--border-1)",
                   }}>
                <p className="text-[13px]" style={{ color: isMine ? "#fff" : "var(--text-1)" }}>{m.content}</p>
                <p className="text-[9px] mt-1 text-right" style={{ color: isMine ? "rgba(255,255,255,0.6)" : "var(--text-3)" }}>
                  {formatTime(m.created_at)}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Quick replies */}
      <div className="px-4 pb-1" style={{ background: "var(--bg-app)" }}>
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar py-1">
          {quickReplies.map(r => (
            <button key={r} onClick={() => sendMessage(r)} disabled={sending||!bookingId||!currentUserId}
                    className="shrink-0 rounded-full px-3 py-1 text-[10px] font-semibold active:scale-95"
                    style={{ background: "var(--bg-card)", color: "var(--text-2)", border: "1px solid var(--border-1)" }}>
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* Input */}
      <div className="px-4 pb-4 pt-2" style={{ background: "var(--bg-app)" }}>
        <div className="flex gap-2">
          <input value={input} onChange={e => setInput(e.target.value)}
                 onKeyDown={e => e.key === "Enter" && sendMessage()}
                 placeholder={l("Type a message…","செய்தியை உள்ளிடவும்…")} aria-label={l("Message","செய்தி")} maxLength={1000} disabled={!bookingId||!currentUserId}
                 className="flex-1 min-w-0 rounded-xl px-4 py-3 text-base outline-none"
                 style={{
                   background: "var(--bg-card)",
                   color: "var(--text-1)",
                   border: "1.5px solid var(--border-2)",
                 }} />
          <button onClick={() => sendMessage()} disabled={!input.trim()||sending||!bookingId||!currentUserId}
                  aria-label="Send message"
                  className="w-11 h-11 rounded-xl flex items-center justify-center active:scale-90 disabled:opacity-40"
                  style={{ background: "var(--brand)" }}>
            <span className="text-white text-[16px]">↑</span>
          </button>
        </div>
      </div>
    </div>
  );
}
