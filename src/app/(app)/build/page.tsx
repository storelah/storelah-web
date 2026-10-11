import { Onboarding } from "@/components/auth/Onboarding";
import { BuildPrompt } from "@/components/BuildPrompt";
import { galleryChips, readGallery } from "@/components/templates/gallery";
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
 * person; without it, a new one starts and their recent conversations are listed, with templates to start from below.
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
        templates={!conversation && gallery.published.length ? <Shelf published={gallery.published} /> : null}
      />
    </div>
  );
}

/** The shelf's cards: the first six overall and the first six of each category, so every chip has a full row. */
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
