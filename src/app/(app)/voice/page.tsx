import { PageTitle } from "@/components/ui";
import { VoiceSession } from "@/components/voice/VoiceSession";
import { getAccess } from "@/lib/access";

export const dynamic = "force-dynamic";

/**
 * A live conversation with the voice ingest agent (agent/README.md): speak or type entries, see where each one
 * went. Open to visitors like every page; starting a session asks them to sign in (the token route refuses them).
 */
export default async function VoicePage() {
  const access = await getAccess();
  const readOnly = access.signedIn && !!access.simulation;
  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <PageTitle sub="Talk to the agent. Each entry is filed into the right table as you speak, and you can confirm, undo or move it here.">Voice</PageTitle>
      <VoiceSession readOnly={readOnly} />
    </div>
  );
}
