import { useLocalSearchParams } from "expo-router";

import { ChangeScreen } from "@/features/numbers/ChangeFlow";

/** One screen of a change to an app's numbers. */
export default function ChangeScreenRoute() {
  const { slug, screen } = useLocalSearchParams<{ slug: string; screen: string }>();
  return <ChangeScreen slug={typeof slug === "string" ? slug : ""} screen={typeof screen === "string" ? screen : ""} />;
}
