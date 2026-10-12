import Link from "next/link";
import { redirect } from "next/navigation";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, BubbleChatIcon, Layers01Icon } from "@hugeicons/core-free-icons";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { templateHref } from "@/components/templates/links";
import { PageTitle } from "@/components/ui";
import { getAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { listMine } from "@/lib/templates/templates";

export const dynamic = "force-dynamic";

/**
 * The Profile tab: who is signed in (the account itself lives with Google; this page only shows it), the person's
 * places that are not in the bottom bar (Chats, and the template gallery), the templates they have made from their apps
 * (drafts included, each opening its page to publish, unpublish or delete it), and Log out. Open to anyone signed in,
 * also before the pre-release code, so Log out is always reachable; the rest needs the code.
 */
export default async function ProfilePage() {
  const access = await getAccess();
  if (!access.signedIn) redirect("/build");
  const user = access;
  const templates = user.admitted ? await listMine(await currentTenantId()) : [];
  const places = user.admitted
    ? [
        { href: "/chats", label: "Chats", sub: "Your conversations with the builder", icon: BubbleChatIcon },
        { href: "/templates", label: "Templates", sub: "Browse every template", icon: Layers01Icon },
      ]
    : [];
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
      {places.length > 0 && (
        <ul className="surface divide-y divide-line">
          {places.map((p) => (
            <li key={p.href}>
              <Link href={p.href} className="flex items-center gap-4 px-5 py-4 transition hover:bg-surface/60">
                <HugeiconsIcon icon={p.icon} size={20} strokeWidth={1.8} className="shrink-0 text-ink-2" />
                <span className="min-w-0 flex-1">
                  <span className="block text-base text-ink">{p.label}</span>
                  <span className="block truncate text-sm text-ink-3">{p.sub}</span>
                </span>
                <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={1.8} className="shrink-0 text-ink-3" />
              </Link>
            </li>
          ))}
        </ul>
      )}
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
    </div>
  );
}
