// The session gate (03-ARCHITECTURE.md "Root"): one state, derived from GET /api/me and this user's consent, that
// app/index.tsx redirects on. A 401 anywhere clears the stored cookie and drops the user back to sign-in. Consent is
// Sign in's footnote: Continue with Google agrees before the browser opens (lib/consent.ts), and the first answer naming
// a user gives that agreement to them.
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";

import type { MeResponse } from "@storelah/shared/api/contracts";

import { ApiFailure, onAuthLost } from "../api/client";
import { clearPersistedQueryCache } from "../api/persister";
import { useMe } from "../api/queries/me";
import { qk } from "../api/queries/keys";
import { claimPendingConsent, sendConsent, useConsent, usePendingConsent } from "../consent";
import { authClient } from "./client";

export type SessionState = "loading" | "signedOut" | "needsCode" | "needsConsent" | "ready" | "readOnly";

export type SessionInput = { me?: MeResponse; error?: unknown };

/**
 * Pure: the gate state for what /api/me answered, whether the signed-in user consented on this device, and whether
 * Continue with Google was just pressed (`agreedBeforeSignIn`: an agreement this answer's user is about to be given, so
 * the gate never flashes Sign in between the answer and that). A read-only session cannot run AI work, so it skips
 * consent. A failure that is not about auth (offline, 5xx) keeps the last answer, else loads. "needsConsent" (signed
 * in, no consent anywhere: rare) goes back to Sign in, where Continue agrees.
 */
export function sessionState({ me, error }: SessionInput, consent: boolean, agreedBeforeSignIn = false): SessionState {
  if (!me) {
    if (error instanceof ApiFailure) {
      if (error.action === "signIn") return "signedOut";
      if (error.action === "invite") return "needsCode";
      if (error.action === "readOnly") return "readOnly";
    }
    return "loading";
  }
  if (me.gate && !me.admitted) return "needsCode";
  if (me.readOnly) return "readOnly";
  if (!consent && !agreedBeforeSignIn && !me.aiConsentAt) return "needsConsent";
  return "ready";
}

type Session = {
  state: SessionState;
  me: MeResponse | undefined;
  /** The failure behind a "loading" that is not resolving (offline, server down), for a retry prompt. */
  error: unknown;
  refetch: () => void;
};

/**
 * Wipes everything the last user left in the cache, for any change of who is signed in, and its copy on the phone
 * (lib/api/persister.ts). The me query is reset, not removed: SessionProvider's useMe observer stays attached,
 * refetches with whatever cookie is stored now, and the next sign-in's invalidate of qk.me reaches it.
 */
export async function resetSessionCache(queryClient: QueryClient): Promise<void> {
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== qk.me[0] });
  const cleared = clearPersistedQueryCache();
  await queryClient.resetQueries({ queryKey: qk.me }).catch(() => {});
  await cleared;
}

/**
 * Signs out and wipes the cache. Used for a lost session (401) and for "Use Another Account". signOut clears the
 * SecureStore cookie before its request goes out, so this works offline too.
 */
export async function signOutAndReset(queryClient: QueryClient): Promise<void> {
  await authClient.signOut().catch(() => {});
  await resetSessionCache(queryClient);
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { data: me, error, refetch } = useMe();
  const consent = useConsent(me?.user.id);
  const pending = usePendingConsent();

  useEffect(() => onAuthLost(() => void signOutAndReset(queryClient)), [queryClient]);

  // The agreement Continue with Google made before anyone was signed in goes to the first user /api/me names after it
  // (admitted or not; the effect below sends it once the account is admitted).
  const userId = me?.user.id;
  useEffect(() => {
    if (pending && userId) claimPendingConsent(userId);
  }, [pending, userId]);

  // Consent given on this device but not yet on the account (just agreed, or agreed offline): record it on the server,
  // then refetch me so aiConsentAt comes back. A read-only (simulated) session never writes.
  const sendable = !!me && consent && me.admitted && !me.readOnly && !me.aiConsentAt;
  useEffect(() => {
    if (!sendable || !userId) return;
    void sendConsent(userId).then((ok) => {
      if (ok) void queryClient.invalidateQueries({ queryKey: qk.me });
    });
  }, [sendable, userId, queryClient]);

  const state = sessionState({ me, error }, consent, pending);
  const value = useMemo<Session>(
    () => ({ state, me, error, refetch: () => void refetch() }),
    [state, me, error, refetch],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession needs a SessionProvider above it.");
  return session;
}
