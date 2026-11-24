import { Redirect, useLocalSearchParams } from "expo-router";

import { LINKS } from "@/lib/links";

/** What's changed? is retired: the app's Settings holds a tile for each change, so an old link opens there. */
export default function WhatsChangedRoute() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <Redirect href={LINKS.app(typeof slug === "string" ? slug : "", "structure")} />;
}
