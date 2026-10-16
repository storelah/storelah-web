import { useLocalSearchParams, useRouter } from "expo-router";

import { TemplateDetail } from "@/features/templates/TemplateDetail";
import { LINKS } from "@/lib/links";

/** One template (web /templates/[slug]). A missing one leads back to the gallery below it (the stack's anchor). */
export default function TemplateScreen() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return (
    <TemplateDetail slug={typeof slug === "string" ? slug : ""} onMissing={() => router.dismissTo(LINKS.templates)} />
  );
}
