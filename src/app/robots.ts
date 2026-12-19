import type { MetadataRoute } from "next";
const base = process.env.NEXT_PUBLIC_SITE_URL || "https://kaizyy.vercel.app";
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/admin/", "/dashboard/", "/my-bookings/", "/profile/", "/settings/"] }], sitemap: `${base}/sitemap.xml` };
}
