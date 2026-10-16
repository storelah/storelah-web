import { Redirect, Stack } from "expo-router";

import { BackToTabs, HEADER_MATERIAL } from "@/features/shell/headers";
import { SessionPending } from "@/features/shell/SessionPending";
import { useSession } from "@/lib/auth/session";
import { useStackMotion } from "@/ui/motion";
import { COLORS } from "@/ui/tokens";

// The gallery is pushed over the tabs (from Settings, or "Browse All Templates" on an empty Apps page or on Build).
// Its first screen has nothing below it in this stack, so it draws its own back button (BackToTabs).
// A screen past the first, opened cold (a deep link) or pushed from outside the stack with `withAnchor`, keeps the
// first screen below it, so its back button leads somewhere.
export const unstable_settings = { anchor: "index" };

export default function TemplatesLayout() {
  const { state } = useSession();
  const motion = useStackMotion();
  // Outside (tabs), so it repeats the tabs' gate: wait while /api/me loads (a cold deep link), and send a lost session
  // back through app/index.tsx.
  if (state === "loading") return <SessionPending />;
  if (state !== "ready" && state !== "readOnly") return <Redirect href="/" />;

  return (
    <Stack
      screenOptions={{
        ...HEADER_MATERIAL,
        ...motion,
        contentStyle: { backgroundColor: COLORS.bg },
        headerBackButtonDisplayMode: "minimal",
      }}
    >
      <Stack.Screen
        name="index"
        options={{ title: "Templates", headerLargeTitleEnabled: true, headerLeft: () => <BackToTabs /> }}
      />
      <Stack.Screen name="[slug]" options={{ title: "", headerLargeTitleEnabled: true }} />
    </Stack>
  );
}
