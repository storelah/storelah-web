import { useRouter } from "expo-router";
import { useCallback } from "react";

import { DayPicker } from "@/features/logs/DayPicker";
import { useNotificationsDay } from "@/store/notifications-day";

// Notifications' "Pick a day" sheet (formSheet, registered in features/shell/RootStack.tsx; the board's v88 n-date), on
// the page in the app's scheme, as Notifications is (the sheet's ground and the root's inks follow it). It shows the
// days the list handed it (store/notifications-day.ts) and hands back the day picked, then closes; opened cold there is
// nothing behind it, so it replaces itself with Notifications.
export default function PickDayScreen() {
  const router = useRouter();
  const { days, today, picked, pick } = useNotificationsDay();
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
  return <DayPicker days={days} today={today} picked={picked} onPick={onPick} onClose={close} />;
}
