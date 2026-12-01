import { Redirect, Stack } from "expo-router";

import { HEADER_MATERIAL } from "@/features/shell/headers";
import { SessionPending } from "@/features/shell/SessionPending";
import { useSession } from "@/lib/auth/session";
import { useStackMotion } from "@/ui/motion";
import { useTheme } from "@/ui/tokens";

// The Templates page is pushed over the tabs (from Home's Add card and Settings' Templates row). It has nothing below
// it in this stack, so it draws its own round back button, and no native header (`poc.html` v70 SCREENS.templates).
// A screen past the first, opened cold (a deep link) or pushed from outside the stack with `withAnchor`, keeps the
// first screen below it, so its back button leads somewhere: a template's page goes back to the list, the list to Home.
export const unstable_settings = { anchor: "index" };

export default function TemplatesLayout() {
  const { state } = useSession();
  const motion = useStackMotion();
  // The page in the app's scheme behind every screen and transition (Settings › Appearance).
  const theme = useTheme();
  // Outside (tabs), so it repeats the tabs' gate: wait while /api/me loads (a cold deep link), and send a lost session
  // back through app/index.tsx.
  if (state === "loading") return <SessionPending />;
  if (state !== "ready" && state !== "readOnly") return <Redirect href="/" />;

  return (
    <Stack
      screenOptions={{
        ...HEADER_MATERIAL,
        ...motion,
        contentStyle: { backgroundColor: theme.ink.bg },
        headerBackButtonDisplayMode: "minimal",
      }}
    >
      <Stack.Screen name="index" options={{ title: "Templates", headerShown: false }} />
      <Stack.Screen name="[slug]" options={{ title: "", headerLargeTitleEnabled: true }} />
    </Stack>
  );
}
