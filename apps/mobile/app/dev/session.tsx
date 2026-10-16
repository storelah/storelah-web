import { useQueryClient } from "@tanstack/react-query";
import { Redirect, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";

import { SessionPending } from "@/features/shell/SessionPending";
import { storeDevSession } from "@/lib/auth/dev-session";
import { resetSessionCache } from "@/lib/auth/session";

/**
 * storelah://dev/session?cookie=… (E2E builds only, src/lib/auth/dev-session.ts): stores the minted session, drops
 * whatever the last user left in the cache, then goes home, where the session gate takes over.
 */
export default function DevSession() {
  const { cookie } = useLocalSearchParams<{ cookie?: string }>();
  const queryClient = useQueryClient();
  const [done, setDone] = useState(false);

  useEffect(() => {
    let live = true;
    void (async () => {
      if (typeof cookie === "string" && (await storeDevSession(cookie).catch(() => false))) {
        await resetSessionCache(queryClient);
      }
      if (live) setDone(true);
    })();
    return () => {
      live = false;
    };
  }, [cookie, queryClient]);

  return done ? <Redirect href="/" /> : <SessionPending />;
}
