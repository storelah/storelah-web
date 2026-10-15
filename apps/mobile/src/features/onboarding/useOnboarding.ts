import { useRouter } from "expo-router";
import { useEffect } from "react";

import { kv } from "@/lib/kv";
import { LINKS } from "@/lib/links";

export const markOnboarded = () => kv.set("storelah:onboarded", true);

/**
 * Opens the onboarding once per device, the first time the shell shows for a signed-in user. The flag is set as it
 * opens, so any way out (Skip, Get Started, Android back, a swipe) counts as seen.
 */
export function useOnboardingOnce(enabled: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!enabled || kv.get("storelah:onboarded") === true) return;
    markOnboarded();
    router.push(LINKS.onboarding);
  }, [enabled, router]);
}
