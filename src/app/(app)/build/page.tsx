import { Onboarding } from "@/components/auth/Onboarding";
import { BuildPrompt } from "@/components/BuildPrompt";
import { getAccess } from "@/lib/access";
import { getConversation, listConversations } from "@/lib/conversations";
import { currentTenantId } from "@/lib/db/tenant";
import { buildModelOptions } from "@/lib/ai/build-models";

export const dynamic = "force-dynamic";

/**
 * The Build page (/build): build an app by talking to the builder. `?c=<id>` reopens a saved conversation of the signed-in
 * person; without it, a new one starts and their recent conversations are listed.
 */
export default async function BuildPage({ searchParams }: { searchParams: Promise<{ c?: string | string[] }> }) {
  const [access, { c }, models] = await Promise.all([getAccess(), searchParams, buildModelOptions()]);
  const member = access.signedIn && access.admitted ? access : null;
  const id = typeof c === "string" ? c : undefined;
  const tenantId = member ? await currentTenantId() : null;
  const [conversation, recent] = member && tenantId
    ? await Promise.all([id ? getConversation(tenantId, member.userId, id) : null, listConversations(tenantId, member.userId, 6)])
    : [null, []];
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
      />
    </div>
  );
}
