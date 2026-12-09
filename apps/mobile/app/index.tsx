import { Redirect } from "expo-router";

import { SessionPending } from "@/features/shell/SessionPending";
import { useSession } from "@/lib/auth/session";

// The entry route: sends each session state to its screen; "ready" and "readOnly" go to the tab shell. Signed in without
// consent anywhere (rare) goes to Sign in too: its footnote is the consent, and Continue agrees for the account.
export default function Home() {
  const { state } = useSession();

  if (state === "signedOut" || state === "needsConsent") return <Redirect href="/sign-in" />;
  if (state === "needsCode") return <Redirect href="/invite" />;
  if (state === "ready" || state === "readOnly") return <Redirect href="/apps" />;

  // "loading": a spinner, or a retry when /api/me cannot be reached.
  return <SessionPending />;
}
