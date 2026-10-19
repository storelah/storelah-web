/**
 * A template in a gallery (/templates and the Build page's "Start with a template"): its name in large type, one small
 * line on what it is for, a large picture of its overview (the "thumb" preview, drawn from sample data) in a rounded
 * frame, and a meta row with who made it on the left (Storelah's avatar, its name and the verified badge for one of
 * its own; someone's initial and name, never a badge, for theirs) and how often it was used on the right ("14 uses",
 * or "Draft"). The whole card opens the template's page; with `link={false}` it is only the lines and the picture, for
 * a gallery that wraps it in its own control (the Build page's shelf, where picking a card selects the template).
 */
import Link from "next/link";
import { StorelahAvatar, VerifiedBadge } from "@/components/Brand";
import type { TemplateDetail } from "@/lib/templates/templates";
import { cardMeta, templateHref } from "./links";
import { TemplatePreview } from "./TemplatePreview";

export function TemplateCard({ template, today, link = true }: { template: TemplateDetail; today: string; link?: boolean }) {
  const meta = cardMeta(template);
  const content = (
    <>
      <div className="min-w-0 space-y-0.5 px-0.5">
        <h3 className="truncate text-lg font-semibold tracking-tight text-ink">{template.name}</h3>
        {template.description && <p className="truncate text-xs text-ink-3">{template.description}</p>}
      </div>
      <div className="overflow-hidden rounded-[var(--radius-sm)] border border-line-strong bg-bg transition-colors duration-200 group-hover:border-ink-3">
        <TemplatePreview spec={template.spec} today={today} variant="thumb" memoKey={`${template.slug}@${template.updatedAt}`} />
      </div>
      <div className="flex items-center justify-between gap-3 px-0.5">
        <span className="flex min-w-0 items-center gap-1.5">
          {meta.author.official ? (
            <StorelahAvatar size={20} />
          ) : (
            <span aria-hidden className="flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-2 text-[10px] font-medium text-ink-2">
              {meta.author.initial}
            </span>
          )}
          <span className="truncate text-xs font-medium text-ink-2">{meta.author.name}</span>
          {meta.author.official && <VerifiedBadge size={14} label="Official Storelah template" />}
        </span>
        <span className="shrink-0 text-xs tabular-nums text-ink-3">{meta.uses}</span>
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
