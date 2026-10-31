/**
 * The public site's identity, in one place: the name, the slogan, the one-sentence description (search results, share
 * cards, JSON-LD) and the origin canonical links, the sitemap and robots.txt point at. Copy kept verbatim from
 * docs/business/marketing/positioning.md.
 */
import { env } from "@/lib/env";

export const SITE_NAME = "storelah";
export const SLOGAN = "The simplest way to store data.";
export const DESCRIPTION = "storelah is the simplest way to store data. Say it, snap it or type it, and it's kept as structured data you own.";

/** The production host. */
export const PRODUCTION_ORIGIN = "https://www.storelah.com";

/**
 * The origin for metadataBase, canonicals, the sitemap and robots.txt: the production host on Railway's production
 * environment, else the app's own origin (BETTER_AUTH_URL, Railway's public domain, localhost; env.publicBaseUrl()).
 */
export function siteOrigin(): string {
  return process.env.RAILWAY_ENVIRONMENT_NAME === "production" ? PRODUCTION_ORIGIN : env.publicBaseUrl();
}

/** Only the production host is indexed; a preview or local copy tells crawlers to stay out. */
export const isIndexedHost = () => siteOrigin() === PRODUCTION_ORIGIN;
