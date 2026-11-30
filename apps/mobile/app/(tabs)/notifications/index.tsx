import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef } from "react";

import { Timeline } from "@/features/notifications/Timeline";
import { TabBarEdge, useTabBarEdgeInset } from "@/features/shell/FloatingTabBar";
import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";
import { useNotificationsOnBand } from "@/features/logs/ground";
import { LINKS } from "@/lib/links";

// Notifications is reminders (features/notifications/Timeline.tsx, the board's v88): Today and Coming up on one
// timeline. The capture log no longer has a screen here: storelah://notifications?entry=<id> (or the older
// storelah://logs?entry=<id>, app/logs.tsx) opens that capture's sheet (app/capture/[id].tsx) over Notifications, once
// per link. The list's cards fade into the page's ground as they come down to the bar (TabBarEdge).
export default function NotificationsScreen() {
  const bottomInset = useTabBarEdgeInset();
  const { entry } = useLocalSearchParams<{ entry?: string }>();
  const band = useNotificationsOnBand();
  const router = useRouter();
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!entry || opened.current === entry) return;
    opened.current = entry;
    router.push(LINKS.capture(entry));
  }, [entry, router]);
  return (
    <>
      <Timeline header={<ReadOnlyNotice />} bottomInset={bottomInset} />
      <TabBarEdge light={!band} />
    </>
  );
}
