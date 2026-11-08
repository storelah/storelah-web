import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/site";
import { TOURS } from "@/lib/landing";

/** The public pages: the landing, its template tours, connecting Claude and the privacy policy. Everything else is members-only or a one-off flow (robots.ts). */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = siteOrigin();
  return [
    { url: origin, changeFrequency: "weekly", priority: 1 },
    ...TOURS.map((t) => ({ url: `${origin}/tour/${t.slug}`, changeFrequency: "monthly" as const, priority: 0.7 })),
    { url: `${origin}/claude`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${origin}/privacy`, changeFrequency: "yearly", priority: 0.3 },
  ];
}
