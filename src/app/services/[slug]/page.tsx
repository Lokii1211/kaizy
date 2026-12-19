import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

const SERVICES: Record<string, { name: string; tamil: string; desc: string }> = {
  "electrician-coimbatore": { name: "Electrician in Coimbatore", tamil: "Electrician anna, veetuke varuvaar", desc: "Verified electricians in Coimbatore for wiring, switches, fans, lights and MCB work. Fixed visit fee, live tracking, secure payment." },
  "plumber-coimbatore": { name: "Plumber in Coimbatore", tamil: "Plumber anna, leak fix pannuvaar", desc: "Verified plumbers in Coimbatore for leaks, taps, bathrooms and pipelines. Fixed visit fee, live tracking, secure payment." },
  "ac-service-coimbatore": { name: "AC Service in Coimbatore", tamil: "AC service, bill clear-a irukkum", desc: "Verified AC technicians in Coimbatore for service, gas refill and repair. Fixed visit fee, live tracking, secure payment." },
  "carpenter-coimbatore": { name: "Carpenter in Coimbatore", tamil: "Carpenter anna, veetuke varuvaar", desc: "Verified carpenters in Coimbatore for doors, furniture repair and fittings. Fixed visit fee, live tracking, secure payment." },
};
export function generateStaticParams() { return Object.keys(SERVICES).map((slug) => ({ slug })); }
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params; const s = SERVICES[slug]; if (!s) return {};
  return { title: `${s.name} | Kaizy`, description: s.desc, openGraph: { title: `${s.name} | Kaizy`, description: s.desc } };
}
export default async function ServicePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params; const s = SERVICES[slug]; if (!s) notFound();
  const faq = { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: [
    { "@type": "Question", name: `How much is the visit fee for ${s.name}?`, acceptedAnswer: { "@type": "Answer", text: "Fixed visit fee ₹49, ₹79 or ₹119 based on distance. Work charges are quoted before work starts." } },
    { "@type": "Question", name: "Are Kaizy workers verified?", acceptedAnswer: { "@type": "Answer", text: "Workers are identity-checked and rated after every job." } },
  ]};
  return (<section style={{ padding: 24 }}>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faq) }} />
    <h1 style={{ fontSize: 32, fontWeight: 800 }}>{s.name}</h1>
    <p style={{ fontWeight: 700, margin: "8px 0" }}>{s.tamil}</p>
    <p>{s.desc}</p>
    <p>Areas: Peelamedu, Saravanampatti, Gandhipuram, Kovaipudur, RS Puram, Saibaba Colony.</p>
    <Link href="/booking" style={{ display: "inline-block", marginTop: 16, padding: "14px 22px", background: "#14213D", color: "#fff", borderRadius: 12, fontWeight: 800 }}>Book now — fixed visit fee</Link>
  </section>);
}
