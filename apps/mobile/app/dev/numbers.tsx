import { Redirect, useLocalSearchParams } from "expo-router";

import { DEV_SESSION_ENABLED } from "@/lib/auth/dev-session";
import { LINKS } from "@/lib/links";

/**
 * storelah://dev/numbers?slug=… (E2E builds only): the way into "Change your numbers" until Data and Settings add theirs
 * (template foundation PRs 31 and 33).
 */
export default function DevNumbers() {
  const { slug } = useLocalSearchParams<{ slug?: string }>();
  if (!DEV_SESSION_ENABLED || typeof slug !== "string") return <Redirect href="/" />;
  return <Redirect href={LINKS.numbers(slug)} />;
}
