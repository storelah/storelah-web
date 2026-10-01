import { BuildPrompt } from "@/components/BuildPrompt";
import { PageTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

export default function BuildPage() {
  return (
    // Cancel main's padding so the bar centres on the visible area under the header.
    <div className="-mb-32 -mt-8 flex min-h-[calc(100dvh-4.5rem)] flex-col py-8">
      <BuildPrompt title={<PageTitle>What&apos;s your new app like?</PageTitle>} />
    </div>
  );
}
