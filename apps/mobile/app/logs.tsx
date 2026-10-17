import { Redirect, useLocalSearchParams } from "expo-router";

import { LINKS } from "@/lib/links";

// The tab was called Logs: storelah://logs (and ?entry=<id>) still lands on Notifications, with the entry it asked for.
export default function LogsRedirect() {
  const { entry } = useLocalSearchParams<{ entry?: string }>();
  return <Redirect href={entry ? LINKS.notificationsEntry(entry) : LINKS.notifications} />;
}
