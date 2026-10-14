import Link from "next/link";
import { getAccess } from "@/lib/access";
import { env } from "@/lib/env";
import { LandingLogIn, LandingLogOut } from "./LandingAccount";

/**
 * The landing header's top right. A member (signed in, code entered in the code box that holding the wordmark opens,
 * HoldUnlock) gets "Open app", straight to their apps. Someone signed in without the code gets "Log out": every app
 * page sends them here, so this is their way out. A visitor sees nothing here (the code box is the way in), or "Log
 * in" while the pre-release gate is off. If the session cannot be read (the database is down), the landing page still
 * renders, just without any of them.
 */
export async function OpenAppButton() {
  const access = await getAccess().catch(() => null);
  if (!access) return null;
  if (!access.signedIn) return env.prereleaseGate() ? null : <LandingLogIn />;
  if (!access.admitted) return <LandingLogOut />;
  return (
    <Link
      href="/apps"
      className="flex h-9 items-center rounded-full bg-brand px-4 text-[12px] font-semibold uppercase tracking-[0.06em] text-white transition-colors hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
    >
      Open app
    </Link>
  );
}
