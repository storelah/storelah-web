/**
 * The public site's identity, in one place: the name, the slogan, the one-sentence description (search results, share
 * cards, JSON-LD) and the origin canonical links, the sitemap and robots.txt point at. Copy kept verbatim from
 * docs/business/marketing/positioning.md.
 */
import { env } from "@/lib/env";

export const SITE_NAME = "storelah";
export const SLOGAN = "The simplest way to store data.";
export const DESCRIPTION = "storelah is the simplest way to store data. Talk to it, then let Claude analyse your data.";

/** The production host. */
export const PRODUCTION_ORIGIN = "https://www.storelah.com";

/**
 * The origin for metadataBase, canonicals, the sitemap, robots.txt and JSON-LD: the production host on Railway's
 * production environment, else the app's own origin (BETTER_AUTH_URL, Railway's public domain, localhost;
 * env.publicBaseUrl()). It is for what search engines and share cards read only. Anything a token or a redirect names,
 * such as the MCP link, uses env.publicBaseUrl(), the origin the server itself is built on.
 */
export function siteOrigin(): string {
  return process.env.RAILWAY_ENVIRONMENT_NAME === "production" ? PRODUCTION_ORIGIN : env.publicBaseUrl();
}

/** Only the production host is indexed; a preview or local copy tells crawlers to stay out. */
export const isIndexedHost = () => siteOrigin() === PRODUCTION_ORIGIN;
