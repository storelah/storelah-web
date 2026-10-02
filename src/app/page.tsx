import { Onboarding } from "@/components/auth/Onboarding";
import { BuildPrompt } from "@/components/BuildPrompt";
import { getAccess } from "@/lib/access";
import { getConversation, listConversations } from "@/lib/conversations";
import { DEMO_TENANT_ID } from "@/lib/db/tenant";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

/**
 * Home: build an app by talking to the builder. `?c=<id>` reopens a saved conversation of the signed-in
 * person; without it, a new one starts and their recent conversations are listed.
 */
export default async function BuildPage({ searchParams }: { searchParams: Promise<{ c?: string | string[] }> }) {
  const [access, { c }] = await Promise.all([getAccess(), searchParams]);
  const member = access.signedIn && access.admitted ? access : null;
  const id = typeof c === "string" ? c : undefined;
  const [conversation, recent] = member
    ? await Promise.all([id ? getConversation(DEMO_TENANT_ID, member.userId, id) : null, listConversations(DEMO_TENANT_ID, member.userId, 6)])
    : [null, []];
  return (
    <div className="pt-2 sm:pt-4">
      <Onboarding />
      {/* Keyed by conversation, so opening another one starts the chat afresh. */}
      <BuildPrompt
        key={conversation?.id ?? "new"}
        signedIn={access.signedIn}
        admitted={!!member}
        model={env.generateModelName()}
        conversation={conversation}
        recent={recent}
      />
    </div>
  );
}
