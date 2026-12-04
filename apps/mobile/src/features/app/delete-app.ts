// Delete app, from a template app's Settings (`poc.html` SHEETS["app-del"], deleteApp): an alert, Cancel and Delete;
// then Home without it, and the undo ring for a moment (features/shell/UndoRing.tsx). The server deletes for good, so
// the delete is sent only once that moment has passed: Undo puts the app back on Home and nothing is sent.
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";

import type { ResponseOf } from "@storelah/shared/api/contracts";

import { useFlowToast } from "@/features/numbers/FlowToast";
import { UNDO_MS, useUndo } from "@/features/shell/UndoRing";
import { failureText } from "@/lib/api/client";
import { deleteAppRequest } from "@/lib/api/queries/apps";
import { qk } from "@/lib/api/queries/keys";
import { LINKS } from "@/lib/links";
import { confirmDestructive } from "@/ui/alerts";
import { label } from "@/ui/copy";
import { haptic } from "@/ui/haptics";

type Apps = ResponseOf<"apps">;

export function useDeleteWithUndo(app: { slug: string; name: string }) {
  const qc = useQueryClient();
  const router = useRouter();
  const say = useFlowToast((s) => s.say);
  const offerUndo = useUndo((s) => s.offerUndo);
  return async () => {
    const ok = await confirmDestructive(label`Delete “${app.name}”?`, "This also deletes everything in it.", "Delete", {
      verbatim: true,
    });
    if (!ok) return;
    const before = qc.getQueryData<Apps>(qk.apps);
    const restore = () => {
      if (before) qc.setQueryData<Apps>(qk.apps, before);
      void qc.invalidateQueries({ queryKey: qk.apps, exact: true });
    };
    void qc.cancelQueries({ queryKey: qk.apps, exact: true });
    qc.setQueryData<Apps>(qk.apps, (list) =>
      list ? { ...list, apps: list.apps.filter((a) => a.slug !== app.slug) } : list,
    );
    haptic.success();
    router.navigate(LINKS.home);
    const timer = setTimeout(() => {
      deleteAppRequest(app.slug, app.name)
        .then(() => {
          void qc.invalidateQueries({ queryKey: qk.apps, exact: true });
          // Every capture log may list the app's recordings.
          void qc.invalidateQueries({ queryKey: qk.captureLogs });
        })
        .catch((e: unknown) => {
          haptic.error();
          restore();
          say(failureText(e));
        });
    }, UNDO_MS);
    offerUndo(`${app.name} deleted`, () => {
      clearTimeout(timer);
      restore();
    });
  };
}
