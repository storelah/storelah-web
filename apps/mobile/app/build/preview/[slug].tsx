import { useLocalSearchParams } from "expo-router";

import { BuildPreview } from "@/features/build/Preview";

/** A template previewed over Build, in a sheet (web /build?preview=<slug>). */
export default function BuildPreviewScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <BuildPreview slug={typeof slug === "string" ? slug : ""} />;
}
