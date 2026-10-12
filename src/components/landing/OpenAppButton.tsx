import Link from "next/link";
import { getAccess } from "@/lib/access";

/**
 * The landing header's top-right "Open app" button, only for someone signed in who has entered the pre-release code
 * (in the app, or by holding the wordmark: HoldUnlock). Everyone else sees nothing here. If the session cannot be read
 * (the database is down), the landing page still renders, just without the button.
 */
export async function OpenAppButton() {
  const access = await getAccess().catch(() => null);
  if (!access?.signedIn || !access.admitted) return null;
  return (
    <Link
      href="/apps"
      className="flex h-9 items-center rounded-full bg-brand px-4 text-[12px] font-semibold uppercase tracking-[0.06em] text-white transition-colors hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
    >
      Open app
    </Link>
  );
}
