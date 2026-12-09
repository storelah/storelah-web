import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { TourHost } from "@/features/onboarding/Tour";
import { RootStack } from "@/features/shell/RootStack";
import { ApiFailure } from "@/lib/api/client";
import { LIFECYCLE_MUTATION_DEFAULTS, LIFECYCLE_QUERY_DEFAULTS, listenForAppLifecycle } from "@/lib/api/lifecycle";
import { MAX_AGE_MS, usePersistedQueryCache } from "@/lib/api/persister";
import { SessionProvider } from "@/lib/auth/session";
import { dropRetiredKeys } from "@/lib/kv";
import { applyAppearance } from "@/ui/appearance";
import { ThemeRoot } from "@/ui/ThemeRoot";

SplashScreen.preventAutoHideAsync().catch(() => {});

// Keyed by PostScript name, matching the fonts the expo-font plugin embeds (app.config.ts). In a dev or store build
// they are already registered; in Expo Go this loads them. On error the app keeps the system fonts.
const FONTS = {
  "Geist-Regular": require("../assets/fonts/Geist-Regular.ttf"),
  "Geist-Medium": require("../assets/fonts/Geist-Medium.ttf"),
  "Geist-SemiBold": require("../assets/fonts/Geist-SemiBold.ttf"),
  "Geist-Bold": require("../assets/fonts/Geist-Bold.ttf"),
  "Geist-Italic": require("../assets/fonts/Geist-Italic.ttf"),
  "Geist-SemiBoldItalic": require("../assets/fonts/Geist-SemiBoldItalic.ttf"),
  "GeistMono-Regular": require("../assets/fonts/GeistMono-Regular.ttf"),
  "GeistMono-Medium": require("../assets/fonts/GeistMono-Medium.ttf"),
};

// Settings an older build kept that nothing reads any more (lib/kv.ts). Storage that throws here must never keep the
// root module from loading: the keys stay for the next launch.
try {
  dropRetiredKeys();
} catch {
  // Nothing to do: they are only unread leftovers.
}
// Settings › Appearance, read from kv as this module loads, so the first frame is already in the chosen scheme (System
// when kv can't be read: ui/appearance.ts readStored). A system call that throws leaves the phone's own scheme.
try {
  applyAppearance();
} catch {
  // The phone's own scheme stands.
}

// Coming back to the app (from the background, not just "inactive") and a connection coming back refetch what is
// mounted and stale (lib/api/lifecycle.ts): React Native has neither event TanStack Query listens for by default.
listenForAppLifecycle();

// A failure the server meant (4xx) is final; only a 503 or a network error is worth another try. Answers stay cached
// as long as the persister keeps them (lib/api/persister.ts), so a screen opened later in the day still draws at once.
// Offline, a request still goes out and fails (networkMode "always"), and reconnecting reads it again (lifecycle.ts).
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: MAX_AGE_MS,
      ...LIFECYCLE_QUERY_DEFAULTS,
      retry: (count, error) => (error instanceof ApiFailure ? error.action === "retry" && count < 3 : count < 2),
    },
    mutations: LIFECYCLE_MUTATION_DEFAULTS,
  },
});

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(FONTS);
  // The splash stays up while the last session's cache comes back from the phone, so the first screen draws from it.
  const restored = usePersistedQueryCache(queryClient);
  const ready = (fontsLoaded || fontError != null) && restored;

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <QueryClientProvider client={queryClient}>
            <SessionProvider>
              <ThemeRoot>
                <RootStack />
                {/* The first open's guide (board v127 rounds 94-96), once per account: over every screen of the stack
                    and the dock; over a row's preview it draws in the preview's own Modal (RowDrawer). */}
                <TourHost />
              </ThemeRoot>
            </SessionProvider>
          </QueryClientProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
