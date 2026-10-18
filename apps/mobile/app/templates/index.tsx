import { useLocalSearchParams } from "expo-router";

import { Gallery } from "@/features/templates/Gallery";

/** The template gallery (web /templates); `?category=` picks a chip, as on the web. */
export default function TemplatesScreen() {
  const { category } = useLocalSearchParams<{ category?: string }>();
  return <Gallery initialCategory={typeof category === "string" ? category : undefined} />;
}
