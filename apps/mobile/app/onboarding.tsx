import { useRouter } from "expo-router";
import { useEffect } from "react";

import { Onboarding } from "@/features/onboarding/Onboarding";
import { markOnboarded } from "@/features/onboarding/useOnboarding";

export default function OnboardingScreen() {
  const router = useRouter();
  // Seen once shown, however it closes (also when opened by a link rather than useOnboardingOnce).
  useEffect(() => {
    markOnboarded();
  }, []);
  const done = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/apps");
  };
  return <Onboarding onDone={done} />;
}
