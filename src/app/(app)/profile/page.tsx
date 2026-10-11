import Link from "next/link";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { templateHref } from "@/components/templates/links";
import { ButtonLink, PageTitle } from "@/components/ui";
import { requirePageAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { listMine } from "@/lib/templates/templates";

export const dynamic = "force-dynamic";

/**
 * Who is signed in (the account itself lives with Google; this page only shows it), and the templates they have
 * made from their apps, drafts included, each opening its page to publish, unpublish or delete it.
 */
export default async function ProfilePage() {
  const user = await requirePageAccess();
  const templates = await listMine(await currentTenantId());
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
      {templates.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xl font-normal tracking-tight text-ink">Your templates</h2>
          <ul className="surface divide-y divide-line">
            {templates.map((t) => (
              <li key={t.slug}>
                <Link href={templateHref(t.slug)} className="flex items-center gap-3 px-5 py-4 transition hover:bg-surface/60">
                  <span className="min-w-0 flex-1 truncate text-base text-ink">{t.name}</span>
                  <span className="shrink-0 text-sm text-ink-3">{t.status === "draft" ? "Draft" : t.adoptCount > 0 ? `Published · adopted ${t.adoptCount}×` : "Published"}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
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
