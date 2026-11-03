import { useLocalSearchParams } from "expo-router";

import { ChangeScreen } from "@/features/numbers/ChangeFlow";

/** One screen of a change to an app's numbers. (Not `screen`: React Navigation keeps that param for itself.) */
export default function ChangeScreenRoute() {
  const { slug, part } = useLocalSearchParams<{ slug: string; part: string }>();
  return <ChangeScreen slug={typeof slug === "string" ? slug : ""} screen={typeof part === "string" ? part : ""} />;
}
