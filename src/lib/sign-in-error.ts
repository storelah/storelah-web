/**
 * When Google (or Apple) sign-in is cancelled or fails, Better Auth sends the browser to its `onAPIError.errorURL` or the
 * sign-in's `errorCallbackURL` with `?error=<code>` (access_denied when the person pressed Cancel, state_mismatch after
 * going Back, and so on). Both point at the landing page (src/lib/auth.ts, HoldUnlock, LandingAccount), which shows the
 * plain line below instead of Better Auth's developer error page. Pure, so tests can check it.
 */

/** The query parameter Better Auth puts the error code in. */
export const SIGN_IN_ERROR_PARAM = "error";

/** The line the landing page shows for a sign-in error code, or null when there is none. */
export function signInErrorMessage(code: string | null | undefined): string | null {
  if (!code) return null;
  return code === "access_denied" ? "Sign-in was cancelled. Try again." : "Sign-in didn't work. Try again.";
}
