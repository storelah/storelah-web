import { useLocalSearchParams } from "expo-router";

import { LogsFeed } from "@/features/logs/LogsFeed";
import { useFloatingTabBarInset } from "@/features/shell/FloatingTabBar";
import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";

// storelah://logs?entry=<id> lands here with that entry scrolled to and highlighted.
export default function LogsScreen() {
  const tabBarInset = useFloatingTabBarInset();
  const { entry } = useLocalSearchParams<{ entry?: string }>();
  return <LogsFeed entry={entry} bottomInset={tabBarInset} header={<ReadOnlyNotice />} />;
}
