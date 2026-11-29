import { useRouter } from "expo-router";
import { useCallback } from "react";

import { DayPicker } from "@/features/logs/DayPicker";
import { useNotificationsOnBand } from "@/features/logs/ground";
import { useNotificationsDay } from "@/store/notifications-day";
import { DarkInkProvider } from "@/ui/tokens";

// Notifications' "Pick a day" sheet (formSheet, registered in features/shell/RootStack.tsx; the board's v88 n-date), on Notifications' own
// ground: the page's white in light mode, the band's dark in dark mode. It shows the days the list handed it (store/notifications-day.ts) and hands back the day picked, then closes;
// opened cold there is nothing behind it, so it replaces itself with Notifications.
export default function PickDayScreen() {
  const router = useRouter();
  const { days, today, picked, pick } = useNotificationsDay();
  const band = useNotificationsOnBand();
  const close = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/notifications");
  }, [router]);
  const onPick = useCallback(
    (day: string) => {
      pick(day);
      close();
    },
    [pick, close],
  );
  const sheet = <DayPicker days={days} today={today} picked={picked} onPick={onPick} onClose={close} />;
  return band ? <DarkInkProvider>{sheet}</DarkInkProvider> : sheet;
}
