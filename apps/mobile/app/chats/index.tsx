import { Redirect, Stack } from "expo-router";

import { ChatsList } from "@/features/logs/ChatsList";
import { SessionPending } from "@/features/shell/SessionPending";
import { useSession } from "@/lib/auth/session";
import { COLORS } from "@/ui/tokens";

// Reached from Settings. The root stack hides headers, so this screen turns its own on.
// It sits outside the tab shell, so it gates on the session itself, as app/(tabs)/_layout.tsx does.
export default function ChatsScreen() {
  const { state } = useSession();
  // While /api/me is loading (a cold deep link) it waits in place, so the route survives.
  if (state === "loading") return <SessionPending />;
  if (state !== "ready" && state !== "readOnly") return <Redirect href="/" />;

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: "Chats",
          // The screen behind is the settings stack, whose route name ("settings") would be read out otherwise.
          headerBackTitle: "Settings",
          headerLargeTitleEnabled: true,
          contentStyle: { backgroundColor: COLORS.bg },
        }}
      />
      <ChatsList />
    </>
  );
}
