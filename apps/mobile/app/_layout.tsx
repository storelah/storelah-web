import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { Platform, StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ApiFailure } from "@/lib/api/client";
import { SessionProvider } from "@/lib/auth/session";
import { COLORS } from "@/ui/tokens";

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

// A failure the server meant (4xx) is final; only a 503 or a network error is worth another try.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, error) => (error instanceof ApiFailure ? error.action === "retry" && count < 3 : count < 2),
    },
  },
});

/** A formSheet over the app (03-ARCHITECTURE.md "Sheets"): at most three detents, the grabber on iOS only. */
const sheet = (detents: number[]) =>
  ({
    presentation: "formSheet",
    sheetAllowedDetents: detents,
    sheetGrabberVisible: Platform.OS === "ios",
    sheetExpandsWhenScrolledToEdge: true,
    contentStyle: { backgroundColor: COLORS.bg },
  }) as const;

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(FONTS);
  const ready = fontsLoaded || fontError != null;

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
              <Stack screenOptions={{ headerShown: false }}>
                <Stack.Screen name="onboarding" options={{ presentation: "fullScreenModal" }} />
                <Stack.Screen name="apps/[slug]/design" options={sheet([0.6, 1])} />
                <Stack.Screen name="apps/[slug]/identity" options={sheet([0.75, 1])} />
                <Stack.Screen name="apps/[slug]/publish" options={sheet([1])} />
                <Stack.Screen name="held/[id]" options={sheet([0.6, 1])} />
                <Stack.Screen name="capture/[id]" options={sheet([0.5, 1])} />
                <Stack.Screen name="capture/legend" options={sheet([0.6, 1])} />
              </Stack>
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
