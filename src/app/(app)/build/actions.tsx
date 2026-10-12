"use server";

import { NewAppCard } from "@/components/templates/NewAppCard";
import { pageMember } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { exportAppSpec } from "@/lib/templates/templates";

/**
 * The finished-app card for one of the signed-in member's apps (by slug), rendered on the server, where
 * TemplatePreview runs: the Build page swaps it in for its plain "Open app" card once a build is done. Null when the
 * caller is not a member or the app is not theirs, and the page keeps the plain card.
 */
export async function newAppCard(slug: string) {
  if (typeof slug !== "string" || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(slug)) return null;
  const member = await pageMember();
  if (!member) return null;
  const exported = await exportAppSpec(await currentTenantId(), slug);
  return exported ? <NewAppCard spec={exported.spec} /> : null;
}
