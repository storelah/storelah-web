import { AiChipIcon, DatabaseIcon, UserShield01Icon } from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import type { ServerProps } from "payload";
import { AdminNavLinks } from "./AdminNavLinks";
import "./admin-nav.css";

/** A Hugeicons icon as a CSS mask: the same strokes the React icons draw, painted in the link's own colour. */
function maskUrl(icon: IconSvgElement): string {
  const attrs = (a: Readonly<Record<string, unknown>>) =>
    Object.entries(a)
      .filter(([k]) => k !== "key")
      .map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${String(v).replace(/currentColor/g, "#000")}"`)
      .join(" ");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">${icon.map(([tag, a]) => `<${tag} ${attrs(a)}/>`).join("")}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** Icons for Payload's collection links, by slug; any other collection gets the generic one. */
const COLLECTION_ICONS: Record<string, IconSvgElement> = {
  admins: UserShield01Icon,
  "ai-models": AiChipIcon,
};

/** Collection slugs are [a-z0-9-_]; anything else is escaped so it cannot break out of the selector. */
const idSelector = (slug: string) => `#nav-${slug.replace(/[^a-zA-Z0-9_-]/g, (c) => `\\${c}`)}`;

/**
 * The top of Payload's sidebar (admin.components.beforeNavLinks): a "Back to app" button and the app's own admin
 * pages (Users, Usage, Costs), above Payload's collection group, which admin-nav.css restyles to match. Payload's nav
 * wrapper, toggler and mobile drawer stay its own, so collapsing and the phone layout behave as before. Collection
 * links are still drawn by Payload; their icons are CSS masks keyed by the ids Payload gives them (nav-<slug>).
 */
export function AdminNav({ payload }: ServerProps) {
  const slugs = payload?.config.collections.map((c) => c.slug) ?? [];
  const css = [
    `.nav .nav-group .nav__link::before{mask-image:${maskUrl(DatabaseIcon)}}`,
    ...slugs.filter((s) => s in COLLECTION_ICONS).map((s) => `.nav .nav-group ${idSelector(s)}::before{mask-image:${maskUrl(COLLECTION_ICONS[s])}}`),
  ].join("\n");
  return (
    <>
      <style>{css}</style>
      <AdminNavLinks />
    </>
  );
}
