import type { MetadataRoute } from "next";
import { PUBLIC_PATHS } from "@/lib/site";
export default function sitemap(): MetadataRoute.Sitemap {
  const base = (process.env.APP_ORIGIN ?? "http://localhost:3000").replace(/\/$/, "");
  return PUBLIC_PATHS.map((p) => ({ url: `${base}${p}` }));
}
