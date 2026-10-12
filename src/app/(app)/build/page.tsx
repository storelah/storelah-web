import { Onboarding } from "@/components/auth/Onboarding";
import { BuildPrompt } from "@/components/BuildPrompt";
import { galleryChips, readGallery, splitStarters } from "@/components/templates/gallery";
import { StarterGrid } from "@/components/templates/StarterCard";
import { TemplateCard } from "@/components/templates/TemplateCard";
import { TemplateShelf } from "@/components/templates/TemplateShelf";
import { localToday } from "@/lib/format";
import type { TemplateDetail } from "@/lib/templates/templates";
import { getAccess } from "@/lib/access";
import { getConversation, listConversations } from "@/lib/conversations";
import { currentTenantId } from "@/lib/db/tenant";
import { buildModelOptions } from "@/lib/ai/build-models";

export const dynamic = "force-dynamic";

/**
 * The Build page (/build): build an app by talking to the builder. `?c=<id>` reopens a saved conversation of the signed-in
 * person; without it, a new one starts with Storelah's starters (general bases) under the prompt, their recent
 * conversations, and the specific templates to start from below.
 */
export default async function BuildPage({ searchParams }: { searchParams: Promise<{ c?: string | string[] }> }) {
  const [access, { c }, models] = await Promise.all([getAccess(), searchParams, buildModelOptions()]);
  const member = access.signedIn && access.admitted ? access : null;
  const id = typeof c === "string" ? c : undefined;
  const tenantId = member ? await currentTenantId() : null;
  const [conversation, recent, gallery] = await Promise.all([
    member && tenantId && id ? getConversation(tenantId, member.userId, id) : null,
    member && tenantId ? listConversations(tenantId, member.userId, 6) : [],
    readGallery({ mine: false }),
  ]);
  const { specific, starters } = splitStarters(gallery.published);
  return (
    <div className="pt-2 sm:pt-4">
      <Onboarding />
      {/* Keyed by conversation, so opening another one starts the chat afresh. */}
      <BuildPrompt
        key={conversation?.id ?? "new"}
        signedIn={access.signedIn}
        admitted={!!member}
        models={models}
        conversation={conversation}
        recent={recent}
        starters={!conversation && starters.length ? <StarterGrid starters={starters} className="pt-3" /> : null}
        templates={!conversation && specific.length ? <Shelf published={specific} /> : null}
      />
    </div>
  );
}

/** The shelf's cards (specific templates only): the first six overall and the first six of each category, so every chip has a full row. */
function Shelf({ published }: { published: TemplateDetail[] }) {
  const today = localToday();
  const seen = new Map<string, number>();
  const picked = published.filter((t, i) => {
    const n = seen.get(t.category) ?? 0;
    seen.set(t.category, n + 1);
    return i < 6 || n < 6;
  });
  return (
    <TemplateShelf
      chips={galleryChips(published)}
      items={picked.map((t) => ({ slug: t.slug, category: t.category, card: <TemplateCard template={t} today={today} /> }))}
    />
  );
}
