import { useLocalSearchParams } from "expo-router";

import { SetupRunner } from "@/features/setup/SetupRunner";

/** One screen of a template's setup. */
export default function SetupStepRoute() {
  const { slug, step } = useLocalSearchParams<{ slug: string; step: string }>();
  return <SetupRunner slug={typeof slug === "string" ? slug : ""} stepId={typeof step === "string" ? step : ""} />;
}
