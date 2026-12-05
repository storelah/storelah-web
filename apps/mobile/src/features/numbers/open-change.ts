// Settings' "Your numbers" tiles (`poc.html` pickChange): each opens its own change, the steps What's changed? used to
// open. Monthly salary opens its sources; Commitments and Planned savings start their step, then When. A commitment's
// preview opens Commitments on that commitment's own sheet (`focus`, its name; round 93).
import { useRouter } from "expo-router";

import type { CommandFacts } from "@storelah/shared/money/commands";
import { openChange } from "@storelah/shared/money/draft";
import type { TemplateSetup, TemplateSpec } from "@storelah/shared/templates/spec";

import { LINKS } from "@/lib/links";

import { useNumbersDraft } from "./draft";

/** A "Your numbers" tile: the salary, the commitments, the savings. */
export type ChangePick = "monthly" | "commits" | "save";

type Frozen = { setup?: TemplateSetup; change?: TemplateSpec["change"] };

/** The step kind each tile's change starts on (revision 10: the savings in RM, `save`). */
const KIND = { commits: "list", save: "save" } as const;

/** The screens of a tile's change, from the app's own config: its `change` row's path, else its step and When. */
export function changePath(config: Frozen | null | undefined, pick: "commits" | "save"): readonly string[] | null {
  const steps = config?.setup?.steps ?? [];
  const kindOf = (id: string) => steps.find((s) => s.id === id)?.kind;
  const row = config?.change?.rows.find((r) => r.path?.length && kindOf(r.path[0]) === KIND[pick]);
  if (row?.path?.length) return row.path;
  const step = steps.find((s) => s.kind === KIND[pick]);
  return step ? [step.id, "when"] : null;
}

export function useOpenChange(slug: string) {
  const router = useRouter();
  const open = useNumbersDraft((s) => s.open);
  return (pick: ChangePick, config: Frozen | null | undefined, facts: CommandFacts, focus?: string) => {
    if (pick === "monthly") {
      router.push(LINKS.numbers(slug, "monthly"));
      return;
    }
    const path = changePath(config, pick);
    if (!path) return;
    open(slug, openChange(facts), path, undefined, focus);
    router.push(LINKS.numbers(slug, path[0]));
  };
}
