import type { MetadataRoute } from "next";
const base = process.env.NEXT_PUBLIC_SITE_URL || "https://kaizyy.vercel.app";
const routes = ["", "/booking", "/pricing", "/help", "/how-kaizy-earns", "/privacy", "/refunds", "/services/electrician-coimbatore", "/services/plumber-coimbatore", "/services/ac-service-coimbatore", "/services/carpenter-coimbatore"];
export default function sitemap(): MetadataRoute.Sitemap {
  return routes.map((r) => ({ url: `${base}${r}`, lastModified: new Date(), changeFrequency: r === "" ? "daily" : "weekly", priority: r === "" ? 1 : 0.8 }));
}
