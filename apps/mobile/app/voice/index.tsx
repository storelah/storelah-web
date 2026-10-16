import { Redirect, Stack } from "expo-router";

import { VoiceScreen } from "@/features/voice/VoiceScreen";
import { SessionPending } from "@/features/shell/SessionPending";
import { useSession } from "@/lib/auth/session";
import { COLORS } from "@/ui/tokens";

// Voice (web /voice), reached from Settings. It sits outside the tab shell, so it gates on the session itself, as
// app/chats does; a read-only session sees the screen but cannot start talking. The root stack hides headers, so this
// screen turns its own on.
export default function VoiceRoute() {
  const { state } = useSession();
  if (state === "loading") return <SessionPending />;
  if (state !== "ready" && state !== "readOnly") return <Redirect href="/" />;

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: "Voice",
          headerLargeTitleEnabled: true,
          headerBackButtonDisplayMode: "minimal",
          contentStyle: { backgroundColor: COLORS.bg },
        }}
      />
      <VoiceScreen readOnly={state === "readOnly"} />
    </>
  );
}
