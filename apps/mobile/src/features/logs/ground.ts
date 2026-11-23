// Notifications' ground (`board-v59` .notif, the founder's of 17 Nov): a light page, the page's own white, in light
// mode; in dark mode it stays on Home's band black, as it was. Its layout, list edge, status bar and day sheet all ask
// here, so they agree.
import { useColorScheme } from "react-native";

/** Notifications is drawn on the band's black (dark mode), else on the page's white. */
export const useNotificationsOnBand = () => useColorScheme() === "dark";
