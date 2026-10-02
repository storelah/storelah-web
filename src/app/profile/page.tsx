import Link from "next/link";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { ButtonLink, PageTitle } from "@/components/ui";
import { requirePageAccess } from "@/lib/access";

export const dynamic = "force-dynamic";

/** Who is signed in. The account itself lives with Google; this page only shows it. */
export default async function ProfilePage() {
  const user = await requirePageAccess();
  return (
    <div className="space-y-8">
      <PageTitle sub="The Google account you are signed in with.">Profile</PageTitle>
      <div className="surface flex flex-wrap items-center gap-5 p-6">
        {user.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- a remote Google avatar; not worth an image loader config
          <img src={user.image} alt="" referrerPolicy="no-referrer" className="h-16 w-16 rounded-full bg-surface object-cover" />
        ) : (
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-surface text-xl text-ink-2" aria-hidden>
            {user.name.slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg tracking-tight text-ink">{user.name}</p>
          <p className="truncate text-sm text-ink-2">{user.email}</p>
        </div>
        <SignOutButton />
      </div>
      <div className="flex flex-wrap gap-3">
        <ButtonLink href="/logs" variant="secondary">
          See everything you have said
        </ButtonLink>
        <Link href="/apps" className="flex h-11 items-center px-2 text-sm text-ink-2 hover:text-ink">
          Back to your apps
        </Link>
      </div>
    </div>
  );
}
