import * as WebBrowser from "expo-web-browser";

import { API_URL } from "../api/config";

export const PRIVACY_URL = `${API_URL}/privacy`;

/** The privacy policy in an in-app browser sheet. */
export function openPrivacyPolicy(): void {
  WebBrowser.openBrowserAsync(PRIVACY_URL).catch(() => {});
}
