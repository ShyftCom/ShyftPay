import type { MetadataRoute } from "next";
import { PRIVATE_PREFIXES } from "@/lib/site";
export default function robots(): MetadataRoute.Robots {
  const base = process.env.APP_ORIGIN?.replace(/\/$/, "");
  return { rules: [{ userAgent: "*", allow: "/", disallow: PRIVATE_PREFIXES }], ...(base ? { sitemap: `${base}/sitemap.xml` } : {}) };
}
