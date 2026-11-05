// The calendar's pill (`poc.html` SHEETS["cal-start"], saveCalStart): the dates this pay month's start can move to, on a
// wheel, and what moving it changes. That pay month only, and the next payday stays as set.
import { useMemo, useState } from "react";

import { startWheel } from "@storelah/shared/money/draft";
import { dayMonth } from "@storelah/shared/money/ymd";

import { Drawer } from "@/features/setup/Drawer";
import { Cta, Hint } from "@/features/setup/parts";
import { Wheel } from "@/features/setup/Wheel";
import { failureText } from "@/lib/api/client";
import { useMoneyFacts, useNumbers } from "@/lib/api/queries/money";
import { haptic } from "@/ui/haptics";

import { useFlowToast } from "./FlowToast";

export function StartSheet({ slug, pm, onClose }: { slug: string; pm: number; onClose: () => void }) {
  const { data: facts } = useMoneyFacts(slug);
  const numbers = useNumbers(slug);
  const say = useFlowToast((s) => s.say);
  const wheel = useMemo(() => (facts ? startWheel(facts, pm) : null), [facts, pm]);
  const [picked, setPicked] = useState<number | null>(null);
  const [error, setError] = useState("");
  if (!wheel) return null;
  const at = picked ?? wheel.start;
  const moved = at !== wheel.start;

  const save = () => {
    if (!moved) {
      onClose();
      say("Nothing changed");
      return;
    }
    setError("");
    numbers.mutate(
      { kind: "moveStart", pm, date: wheel.dates[at] },
      {
        onSuccess: () => {
          haptic.success();
          onClose();
          say("Saved");
        },
        onError: (e) => {
          haptic.error();
          setError(failureText(e));
        },
      },
    );
  };

  return (
    <Drawer title={wheel.title} onClose={onClose} testID="start-sheet">
      <Wheel
        labels={wheel.dates.map(dayMonth)}
        start={wheel.start}
        onPick={setPicked}
        label="Start date"
        testID="wheel-start"
      />
      <Hint text={error || (moved ? wheel.changes : "")} bad={!!error} center testID="start-line" />
      <Cta label="Save" paper onPress={save} loading={numbers.isPending} testID="start-save" />
    </Drawer>
  );
}
