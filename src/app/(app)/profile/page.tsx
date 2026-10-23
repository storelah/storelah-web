import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, BubbleChatIcon, Layers01Icon, Shield01Icon } from "@hugeicons/core-free-icons";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { templateHref } from "@/components/templates/links";
import { ConnectedAis } from "@/components/connect/ConnectedAis";
import { UsageQuotas } from "@/components/UsageQuotas";
import { requirePageAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { weeklyUsage } from "@/lib/rate-limit";
import { listMine } from "@/lib/templates/templates";
import { BackButton } from "../notifications/BackButton";

export const dynamic = "force-dynamic";

/**
 * Settings: the Profile tab from sm up, and on a phone (whose bar has no Profile) the gear at the top right of Notifications.
 * Who is signed in (the account itself lives with Google; this page only shows it), this week's Build and Ingest
 * quotas (src/lib/rate-limit.ts), the AI apps connected to their data (Connected AIs, src/components/connect/ConnectedAis.tsx), the places that are not in the bottom bar (Chats, the template gallery, and Admin for
 * an admin), the templates they have made from their apps
 * (drafts included, each opening its page to publish, unpublish or delete it), and Log out. Members only, like every
 * app page; someone signed in without the pre-release code logs out from the landing page instead (OpenAppButton).
 */
export default async function ProfilePage() {
  const user = await requirePageAccess();
  const tenantId = await currentTenantId();
  const [templates, usage] = await Promise.all([listMine(tenantId), weeklyUsage(user.userId)]);
  const places = [
    { href: "/chats", label: "Chats", sub: "Your conversations with the builder", icon: BubbleChatIcon },
    { href: "/templates", label: "Templates", sub: "Browse every template", icon: Layers01Icon },
    ...(user.role === "admin" && !user.simulation ? [{ href: "/admin", label: "Admin", sub: "The admin panel", icon: Shield01Icon }] : []),
  ];
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center gap-1">
        <span className="sm:hidden">
          <BackButton />
        </span>
        <h1 className="text-2xl font-normal tracking-tight text-ink sm:text-4xl">Settings</h1>
      </div>
      <div className="surface flex flex-wrap items-center gap-5 p-6">
        {user.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- a remote Google avatar; not worth an image loader config
          <img src={user.image} alt="" referrerPolicy="no-referrer" className="h-16 w-16 rounded-full bg-surface object-cover" />
        ) : (
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-surface text-xl text-ink-2" aria-hidden>
            {user.name.slice(0, 1).toUpperCase()}
          </span>
        )}
        {/* A 12rem basis, not flex-1's 0: on a phone the row then wraps (Log out drops below) instead of squeezing the name and email to a few letters. */}
        <div className="min-w-0 grow basis-48">
          <p className="truncate text-lg tracking-tight text-ink">{user.name}</p>
          <p className="truncate text-sm text-ink-2">{user.email}</p>
        </div>
        <SignOutButton />
      </div>
      <UsageQuotas usage={usage} />
      <ConnectedAis userId={user.userId} tenantId={tenantId} readOnly={!!user.simulation} />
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
