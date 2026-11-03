import { Onboarding } from "@/components/auth/Onboarding";
import { BuildPrompt, type TemplateChoice } from "@/components/BuildPrompt";
import { builtIn, readGallery } from "@/components/templates/gallery";
import { TemplateCard } from "@/components/templates/TemplateCard";
import { localToday } from "@/lib/format";
import { getTemplate, type TemplateDetail } from "@/lib/templates/templates";
import { requirePageAccess } from "@/lib/access";
import { getConversation } from "@/lib/conversations";
import { currentTenantId } from "@/lib/db/tenant";
import { buildModelOptions } from "@/lib/ai/build-models";
import { buildModelQuotas } from "@/lib/ai/usage";
import type { ModelQuota } from "@/lib/ai/models";
import { needsSetup } from "@storelah/shared/templates/spec";

export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : undefined);
const choiceOf = (t: Pick<TemplateDetail, "slug" | "name" | "icon">): TemplateChoice => ({ slug: t.slug, name: t.name, icon: t.icon });

/**
 * The Build page (/build): templates come first. A new app starts from a template picked here (Storelah's three featured
 * ones, as the gallery's cards under the prompt bar, each opening its preview: `?preview=<slug>`, read by BuildPrompt)
 * or handed in as `?template=<slug>` (a template page's "Customise template", which may be a community template); then
 * either it is used as it is, or the builder fits it in a conversation. `?c=<id>` reopens a saved conversation of the
 * signed-in person, with the template it started from.
 */
export default async function BuildPage({ searchParams }: { searchParams: Promise<{ c?: string | string[]; template?: string | string[] }> }) {
  // The page gates itself: the layout's gate does not run again on a client-side navigation.
  const [member, params, models] = await Promise.all([requirePageAccess(), searchParams, buildModelOptions()]);
  const id = one(params.c);
  const tenantId = await currentTenantId();
  const [conversation, gallery, quotas] = await Promise.all([
    id ? getConversation(tenantId, member.userId, id) : null,
    readGallery({ mine: false }),
    readQuotas(models.models),
  ]);
  // The pick to open with: the conversation's base, else ?template= (any template the reader may see, their drafts included).
  const wanted = conversation ? (conversation.templateSlug ?? undefined) : one(params.template);
  const known = wanted ? gallery.published.find((t) => t.slug === wanted) : undefined;
  const found = known ?? (wanted ? await getTemplate(wanted, tenantId).catch(() => null) : null);
  // Only setup can start some templates, so they can't be picked here: their sheet says so.
  const initial = found && !needsSetup(found.spec) ? found : null;
  return (
    <div className="pt-2 sm:pt-4">
      <Onboarding />
      {/* Keyed by conversation, so opening another one starts the chat afresh. */}
      <BuildPrompt
        key={conversation?.id ?? "new"}
        models={models}
        quotas={quotas}
        conversation={conversation}
        initialTemplate={initial ? choiceOf(initial) : null}
        templates={conversation ? [] : pickItems(builtIn(gallery.published))}
      />
    </div>
  );
}

/**
 * The picker's quotas, as /api/models reports them (a member only, like that route), so the picker asks for nothing
 * when the page opens. Never fails the page: without them the picker shows no figures until it reloads.
 */
async function readQuotas(ids: Parameters<typeof buildModelQuotas>[0]): Promise<ModelQuota[]> {
  try {
    return await buildModelQuotas(ids);
  } catch (e) {
    console.error("Model quotas could not be read:", e);
    return [];
  }
}

/** Storelah's templates as the gallery's cards (server-drawn thumbs, memoised per template version), each a choice. */
function pickItems(templates: TemplateDetail[]) {
  const today = localToday();
  return templates.map((t) => ({ ...choiceOf(t), card: <TemplateCard template={t} today={today} link={false} /> }));
}
