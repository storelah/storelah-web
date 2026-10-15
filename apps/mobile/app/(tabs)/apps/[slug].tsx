import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback } from "react";

import type { AppViewName } from "@storelah/shared/app/views";

import { AppPage } from "@/features/app/AppPage";
import { parseView } from "@/features/app/ViewSwitcher";

// storelah://apps/<slug>?view=<overview|data|recordings|structure> lands here on that view. The view stays in the
// route, so the overview keeps a clean URL (no `view`) as on the web.
export default function AppScreen() {
  const router = useRouter();
  const { slug, view } = useLocalSearchParams<{ slug: string; view?: string }>();
  const onView = useCallback(
    (next: AppViewName) => router.setParams({ view: next === "overview" ? undefined : next }),
    [router],
  );
  return <AppPage slug={typeof slug === "string" ? slug : ""} view={parseView(view)} onView={onView} />;
}
