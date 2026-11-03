"use server";

import type { TemplateChoice } from "@/components/BuildPrompt";
import { NewAppCard } from "@/components/templates/NewAppCard";
import { TemplateOverview } from "@/components/templates/TemplateOverview";
import { pageMember, requirePageAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { SLUG } from "@/lib/templates/http";
import { exportAppSpec, getTemplate } from "@/lib/templates/templates";
import { needsSetup } from "@storelah/shared/templates/spec";

/**
 * A published template drawn for the Build page's preview sheet (TemplateOverview, as on its own page, rendered on the
 * server where TemplatePreview runs), with the pick it would make: a published template, or the reader's own draft (it
 * can be picked by URL and used, like on its page). Null for a malformed slug or a template the reader cannot see.
 * Someone no longer a member (their session ended since the page loaded) is sent to the landing page, as the page
 * itself would be. While an admin simulates an account the read goes without a workspace: a server action counts as a
 * write then (currentTenantId would refuse it), and published templates are all the simulated view can use anyway.
 */
export async function templatePreview(slug: string): Promise<{ choice: TemplateChoice; setup: boolean; overview: React.ReactNode } | null> {
  if (typeof slug !== "string" || !SLUG.test(slug)) return null;
  const member = await requirePageAccess();
  const template = await getTemplate(slug, member.simulation ? undefined : await currentTenantId());
  if (!template || (template.status !== "published" && !template.isMine)) return null;
  return { choice: { slug: template.slug, name: template.name, icon: template.icon }, setup: needsSetup(template.spec), overview: <TemplateOverview template={template} heading="h2" /> };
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
