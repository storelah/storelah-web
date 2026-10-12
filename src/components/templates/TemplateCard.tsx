/**
 * A template in a gallery (/templates and the Build page's "Start with a template"): a large picture of its overview
 * (the "thumb" preview, drawn from sample data) in a rounded frame, and under it the author's avatar, the template's
 * name, the author and how often it was adopted, and the tables it makes ("Stores workouts, weigh-ins"). The whole card
 * opens the template's page; with `link={false}` it is only the picture and the lines, for a gallery that wraps it in
 * its own control (the Build page's shelf, where picking a card selects the template).
 */
import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { Download04Icon } from "@hugeicons/core-free-icons";
import { BrandMark } from "@/components/Brand";
import type { TemplateDetail } from "@/lib/templates/templates";
import { storesLine } from "./describe";
import { adoptedLabel, templateHref } from "./links";
import { TemplatePreview } from "./TemplatePreview";

/** Storelah's sphere for a default, else the author's initial in a grey circle. */
function AuthorAvatar({ template }: { template: Pick<TemplateDetail, "isDefault" | "authorName"> }) {
  if (template.isDefault) {
    return (
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-bg">
        <BrandMark size={20} />
      </span>
    );
  }
  return (
    <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-2 text-sm font-medium text-ink-2">
      {template.authorName.trim().slice(0, 1).toUpperCase() || "?"}
    </span>
  );
}

export function TemplateCard({ template, today, link = true }: { template: TemplateDetail; today: string; link?: boolean }) {
  const draft = template.status === "draft";
  const content = (
    <>
      <div className="overflow-hidden rounded-[var(--radius-lg)] border border-line bg-bg transition-colors duration-200 group-hover:border-line-strong">
        <TemplatePreview spec={template.spec} today={today} variant="thumb" memoKey={`${template.slug}@${template.updatedAt}`} />
      </div>
      <div className="flex items-start gap-3 px-0.5">
        <AuthorAvatar template={template} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-medium text-ink">{template.name}</h3>
          <p className="flex min-w-0 items-center gap-2 text-xs text-ink-3">
            <span className="truncate">{template.authorName}</span>
            <span aria-hidden>·</span>
            {draft ? (
              <span className="shrink-0">Draft</span>
            ) : (
              <span className="flex shrink-0 items-center gap-1" title={adoptedLabel(template.adoptCount)}>
                <HugeiconsIcon icon={Download04Icon} size={13} strokeWidth={1.8} aria-hidden />
                <span className="tabular-nums">{template.adoptCount.toLocaleString("en")}</span>
                <span className="sr-only">{template.adoptCount === 1 ? "adoption" : "adoptions"}</span>
              </span>
            )}
          </p>
          <p className="truncate text-xs text-ink-3">Stores {storesLine(template.spec)}</p>
        </div>
      </div>
    </>
  );
  if (!link) return <div className="block min-w-0 space-y-3">{content}</div>;
  return (
    <Link href={templateHref(template.slug)} className="group block min-w-0 space-y-3 rounded-[var(--radius-lg)] outline-none focus-visible:ring-4 focus-visible:ring-surface-2">
      {content}
    </Link>
  );
}
