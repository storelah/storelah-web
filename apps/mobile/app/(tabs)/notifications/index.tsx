import { useLocalSearchParams } from "expo-router";

import { LogsFeed } from "@/features/logs/LogsFeed";
import { TabBarEdge, useTabBarEdgeInset } from "@/features/shell/FloatingTabBar";
import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";
import { useNotificationsOnBand } from "@/features/logs/ground";

// storelah://notifications?entry=<id> (or the older storelah://logs?entry=<id>, app/logs.tsx) lands here with that
// entry scrolled to, highlighted and opened in its detail sheet (app/capture/[id].tsx). The list stays the screen's
// first view (the large title collapses with it); its rows fade into the page's ground as they come down to the bar
// (TabBarEdge: the white in light mode, the black in dark), and its end is padded past that fade.
export default function NotificationsScreen() {
  const bottomInset = useTabBarEdgeInset();
  const { entry } = useLocalSearchParams<{ entry?: string }>();
  const band = useNotificationsOnBand();
  return (
    <>
      <LogsFeed entry={entry} bottomInset={bottomInset} header={<ReadOnlyNotice />} />
      <TabBarEdge light={!band} />
    </>
  );
}
