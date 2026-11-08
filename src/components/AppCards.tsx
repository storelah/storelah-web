/**
 * The Apps page's list: one horizontal card per app, two across from `lg`, one below. The card is the landing's
 * "Our templates." card laid on its side: on the left, the larger share, the app's screen as it opens (cropped from the
 * top, fading out where the card cuts it); on the right, behind a soft line, its name over a round arrow. The whole
 * card opens the app. An app not made from a template with a picture (public/app-cards) shows its own tile on a soft
 * tint of its colour instead. No state: renders on the server.
 */
import Image from "next/image";
import Link from "next/link";
import { AppTile } from "@/components/AppIcon";
import { appIconOf } from "@/lib/app-icons";
import type { App } from "@/lib/db/schema";
import { APP_THEMES } from "@/lib/themes";

/**
 * The picture of an app made from one of Storelah's templates: its screen as it opens. Expenses only once set up: an
 * app adopted from the old Finance template under the same slug has no setup and looks nothing like it.
 */
function cardImageOf(app: App): string | null {
  if (app.templateSlug === "todo") return "/app-cards/todo.webp";
  if (app.templateSlug === "personal-finance" && app.config && "setup" in app.config) return "/app-cards/expenses.webp";
  return null;
}

export function AppCards({ apps }: { apps: App[] }) {
  return (
    <ul className="grid grid-cols-1 gap-5 lg:grid-cols-2" aria-label="Apps">
      {apps.map((app, i) => (
        // data-bin-target: where an entry filed into this app flies to after a capture (CaptureDock).
        <li key={app.id} data-bin-target={app.slug}>
          <AppCardRow app={app} eager={i < 2} />
        </li>
      ))}
    </ul>
  );
}

function AppCardRow({ app, eager }: { app: App; eager: boolean }) {
  const image = cardImageOf(app);
  const theme = app.color ? APP_THEMES[app.color] : null;
  return (
    <Link
      href={`/apps/${app.slug}`}
      className="group grid h-[220px] grid-cols-[3fr_2fr] overflow-hidden rounded-[20px] border border-[#e9e9ec] bg-bg text-ink transition-[transform,border-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1 hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:h-[264px]"
    >
      <span className="relative overflow-hidden border-r border-[#f0f0f2]">
        {image ? (
          <>
            <Image src={image} alt="" fill sizes="(min-width: 1024px) 290px, 60vw" loading={eager ? "eager" : undefined} className="object-cover object-top" />
            {/* The screen fades out where the card cuts it, so no chart or row ends mid-way. */}
            <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[30%] bg-linear-to-b from-bg/0 to-bg" aria-hidden />
          </>
        ) : (
          <span className="absolute inset-0 flex items-center justify-center" style={{ background: theme?.card.bar ?? "var(--color-surface)" }}>
            <AppTile icon={appIconOf(app).icon} className="w-24 sm:w-28" />
          </span>
        )}
      </span>
      <span className="flex min-w-0 flex-col justify-between gap-3 p-[18px] sm:p-[22px]">
        <span className="line-clamp-3 text-[19px] leading-tight font-semibold tracking-[-0.02em] break-words sm:text-[22px]">{app.name}</span>
        <span
          className="grid h-[34px] w-[34px] flex-none place-items-center self-end rounded-full bg-[#f4f4f5] transition-[transform,background-color,color] duration-[250ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-[3px] group-hover:bg-ink group-hover:text-white motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
          aria-hidden
        >
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 10h12M11 5l5 5-5 5" />
          </svg>
        </span>
      </span>
    </Link>
  );
}
