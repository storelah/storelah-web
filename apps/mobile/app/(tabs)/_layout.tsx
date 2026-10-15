import { Redirect, Tabs } from "expo-router";

import { useOnboardingOnce } from "@/features/onboarding/useOnboarding";
import { FloatingTabBar } from "@/features/shell/FloatingTabBar";
import { useActivityHeartbeat } from "@/lib/activity";
import { useSession } from "@/lib/auth/session";

// The signed-in shell: Apps and Logs under one floating bar. Tab switches never animate (04-DESIGN-SYSTEM.md).
export default function TabsLayout() {
  const { state } = useSession();
  const inside = state === "ready" || state === "readOnly";
  useActivityHeartbeat(state === "ready");
  useOnboardingOnce(inside);

  // A lost session (or one that needs a code or consent) goes back through the gate in app/index.tsx.
  if (!inside) return <Redirect href="/" />;

  return (
    <Tabs tabBar={(props) => <FloatingTabBar {...props} />} screenOptions={{ headerShown: false, animation: "none" }}>
      <Tabs.Screen name="apps" options={{ title: "Apps" }} />
      <Tabs.Screen name="logs" options={{ title: "Logs" }} />
    </Tabs>
  );
}
