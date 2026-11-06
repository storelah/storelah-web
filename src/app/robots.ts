import type { MetadataRoute } from "next";
import { isIndexedHost, siteOrigin } from "@/lib/site";

/**
 * robots.txt: crawl the public marketing pages (sitemap.ts lists them); keep out the app, sign-in, the admin, the API,
 * the MCP endpoint and the one-off flows (connect, unsubscribe). A preview or local copy is kept out entirely.
 */
export default function robots(): MetadataRoute.Robots {
  if (!isIndexedHost()) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/cms-api/",
        "/admin",
        "/mcp",
        "/connect",
        "/unsubscribe",
        "/apps",
        "/docs",
        "/notifications",
        "/profile",
        "/templates",
        "/voice",
        "/*?next=",
      ],
    },
    sitemap: `${siteOrigin()}/sitemap.xml`,
  };
}
