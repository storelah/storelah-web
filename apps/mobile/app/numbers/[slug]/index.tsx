import { useLocalSearchParams } from "expo-router";

import { WhatsChanged } from "@/features/numbers/ChangeFlow";

/** What's changed? */
export default function WhatsChangedRoute() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <WhatsChanged slug={typeof slug === "string" ? slug : ""} />;
}
