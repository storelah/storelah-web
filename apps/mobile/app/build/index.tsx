import { useLocalSearchParams } from "expo-router";

import { BuildScreen } from "@/features/build/BuildScreen";

/** Build (web /build): pick a template, then make the app as it is or customise it. `?template=` opens with a pick. */
export default function BuildIndexScreen() {
  const { template } = useLocalSearchParams<{ template?: string }>();
  return <BuildScreen template={typeof template === "string" && template ? template : undefined} />;
}
