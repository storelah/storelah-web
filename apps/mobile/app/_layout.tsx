import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { RootStack } from "@/features/shell/RootStack";
import { ApiFailure } from "@/lib/api/client";
import { MAX_AGE_MS, usePersistedQueryCache } from "@/lib/api/persister";
import { SessionProvider } from "@/lib/auth/session";

SplashScreen.preventAutoHideAsync().catch(() => {});

// Keyed by PostScript name, matching the fonts the expo-font plugin embeds (app.config.ts). In a dev or store build
// they are already registered; in Expo Go this loads them. On error the app keeps the system fonts.
const FONTS = {
  "Geist-Regular": require("../assets/fonts/Geist-Regular.ttf"),
  "Geist-Medium": require("../assets/fonts/Geist-Medium.ttf"),
  "Geist-SemiBold": require("../assets/fonts/Geist-SemiBold.ttf"),
  "GeistMono-Regular": require("../assets/fonts/GeistMono-Regular.ttf"),
  "GeistMono-Medium": require("../assets/fonts/GeistMono-Medium.ttf"),
};

// A failure the server meant (4xx) is final; only a 503 or a network error is worth another try. Answers stay cached
// as long as the persister keeps them (lib/api/persister.ts), so a screen opened later in the day still draws at once.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: MAX_AGE_MS,
      retry: (count, error) => (error instanceof ApiFailure ? error.action === "retry" && count < 3 : count < 2),
    },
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
              <StatusBar style="dark" />
              <RootStack />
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
