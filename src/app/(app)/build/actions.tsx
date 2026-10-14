"use server";

import type { TemplateChoice } from "@/components/BuildPrompt";
import { NewAppCard } from "@/components/templates/NewAppCard";
import { TemplateOverview } from "@/components/templates/TemplateOverview";
import { pageMember } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { SLUG } from "@/lib/templates/http";
import { exportAppSpec, getTemplate } from "@/lib/templates/templates";

/**
 * A published template drawn for the Build page's preview sheet (TemplateOverview, as on its own page, rendered on the
 * server where TemplatePreview runs), with the pick it would make. Null for a malformed slug, a template that does not
 * exist, or a draft (only a published template can be used from Build), and for anyone not a member.
 */
export async function templatePreview(slug: string): Promise<{ choice: TemplateChoice; overview: React.ReactNode } | null> {
  if (typeof slug !== "string" || !SLUG.test(slug)) return null;
  const member = await pageMember();
  if (!member) return null;
  const template = await getTemplate(slug, await currentTenantId());
  if (!template || template.status !== "published") return null;
  return { choice: { slug: template.slug, name: template.name, icon: template.icon }, overview: <TemplateOverview template={template} heading="h2" /> };
}

/**
 * The finished-app card for one of the signed-in member's apps (by slug), rendered on the server, where
 * TemplatePreview runs: the Build page swaps it in for its plain "Open app" card once a build is done.
 * - `{ card }`: the app, drawn.
 * - `{ missing: true }`: the member has no such app (deleted since, e.g. an old conversation reopened), so the page
 *   says so instead of offering a link that leads nowhere.
 * - null: not a member, or a malformed slug; the page keeps the plain card.
 */
export async function newAppCard(slug: string): Promise<{ card: React.ReactNode } | { missing: true } | null> {
  if (typeof slug !== "string" || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(slug)) return null;
  const member = await pageMember();
  if (!member) return null;
  const exported = await exportAppSpec(await currentTenantId(), slug);
  return exported ? { card: <NewAppCard spec={exported.spec} /> } : { missing: true };
}
