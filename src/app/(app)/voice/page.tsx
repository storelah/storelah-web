import type { Metadata } from "next";
import { PageTitle } from "@/components/ui";
import { VoiceSession } from "@/components/voice/VoiceSession";
import { requirePageAccess } from "@/lib/access";

export const metadata: Metadata = { title: "Voice" };

export const dynamic = "force-dynamic";

/**
 * A live conversation with the voice ingest agent (agent/README.md): speak or type entries, see where each one
 * went. Members only, like every app page (requirePageAccess); the token route checks again (guardApi).
 */
export default async function VoicePage() {
  // The page gates itself: the layout's gate does not run again on a client-side navigation.
  const readOnly = !!(await requirePageAccess()).simulation;
  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <PageTitle sub="Talk to the agent. Each entry is filed into the right table as you speak, and you can confirm, undo or move it here.">Voice</PageTitle>
      <VoiceSession readOnly={readOnly} />
    </div>
  );
}
