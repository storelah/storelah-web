/**
 * A template in a gallery (/templates and the Build page's "Start with a template"): its name in large type, one small
 * line on what it is for, a large picture of its overview (the "thumb" preview, drawn from sample data) in a rounded
 * frame, and a meta row with Storelah's sphere on the left (the author's initial for someone's own) and how often it
 * was used on the right ("14 uses", or "Draft"). The whole card opens the template's page; with `link={false}` it is
 * only the lines and the picture, for a gallery that wraps it in its own control (the Build page's shelf, where picking
 * a card selects the template).
 */
import Link from "next/link";
import { BrandMark } from "@/components/Brand";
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
      <div className="overflow-hidden rounded-[var(--radius-lg)] border border-line bg-bg transition-colors duration-200 group-hover:border-line-strong">
        <TemplatePreview spec={template.spec} today={today} variant="thumb" memoKey={`${template.slug}@${template.updatedAt}`} />
      </div>
      <div className="flex items-center justify-between gap-3 px-0.5">
        {meta.mark === "storelah" ? (
          <BrandMark size={18} />
        ) : (
          <span aria-hidden className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-surface-2 text-[10px] font-medium text-ink-2">
            {meta.initial}
          </span>
        )}
        <span className="text-xs tabular-nums text-ink-3">{meta.uses}</span>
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
