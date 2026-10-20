/**
 * One template, as a reader looks at it before using it: its icon and name, its byline (bylineOf, as the Expo app's
 * page reads it: "14 uses" for Storelah's, "Ada · 3 uses" for someone's, "Draft by Ada") and description, what it is good
 * for, stores and shows (TemplateAbout), and the whole overview drawn from sample data, as an app made from it would
 * look once it has entries. Shared by the template's page (/templates/[slug], with its way back, its actions and a
 * draft's note) and the Build page's preview sheet (TemplatePreviewSheet, whose actions sit in the sheet's foot).
 * A Server Component: the preview is drawn on the server (TemplatePreview).
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft02Icon } from "@hugeicons/core-free-icons";
import { AppTile } from "@/components/AppIcon";
import { Eyebrow } from "@/components/ui";
import { appIconOf } from "@/lib/app-icons";
import { localToday } from "@/lib/format";
import { bylineOf } from "@storelah/shared/templates/gallery";
import type { TemplateDetail } from "@/lib/templates/templates";
import { TemplateAbout } from "./TemplateAbout";
import { TemplatePreview } from "./TemplatePreview";

export function TemplateOverview({
  template,
  back,
  actions,
  note,
  heading: Heading = "h1",
}: {
  template: TemplateDetail;
  /** The round back button before the name (the page only). */
  back?: { href: string; label: string };
  /** Under the description (the page's TemplateActions). */
  actions?: ReactNode;
  /** Above the preview (a draft's DraftNote). */
  note?: ReactNode;
  /** The name's heading level: h1 on the page, h2 inside the Build page's sheet. */
  heading?: "h1" | "h2";
}) {
  const draft = template.status === "draft";
  const look = appIconOf({ slug: template.slug, name: template.name, icon: template.icon });
  // A template without its own "Good for" line lets its description stand in there rather than say it twice.
  const goodFor = template.goodFor || template.description;

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div className="flex items-start gap-1.5">
          {back && (
            <Link
              href={back.href}
              aria-label={back.label}
              title={back.label}
              className="-ml-1 mr-1 mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface text-ink-2 transition outline-none hover:bg-surface-2 hover:text-ink focus-visible:ring-4 focus-visible:ring-surface-2 sm:mt-1"
            >
              <HugeiconsIcon icon={ArrowLeft02Icon} size={18} strokeWidth={1.8} />
            </Link>
          )}
          <span className="mr-1.5 mt-0.5 shrink-0 sm:mt-1">
            <AppTile icon={look.icon} className="w-11" />
          </span>
          <Heading className="min-w-0 text-3xl font-normal tracking-tight text-ink sm:text-4xl">{template.name}</Heading>
        </div>
        <div className="max-w-2xl space-y-1">
          <p className="text-sm tabular-nums text-ink-3">{bylineOf(template)}</p>
          {template.goodFor && template.description && <p className="text-base leading-relaxed text-ink-2">{template.description}</p>}
        </div>
        {actions}
      </div>

      <TemplateAbout goodFor={goodFor} spec={template.spec} />

      {note}

      <div className="space-y-3">
        {!draft && <Eyebrow>Shown with sample entries</Eyebrow>}
        <TemplatePreview spec={template.spec} today={localToday()} memoKey={`${template.slug}@${template.updatedAt}`} />
      </div>
    </div>
  );
}
