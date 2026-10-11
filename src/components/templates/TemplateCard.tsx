/**
 * A template in a list (the docs page's Templates section): a small picture of its overview (the "thumb" preview,
 * drawn from sample data), its name, author, description and how often it was adopted. The whole card opens the
 * template's page. One per row, so the sidebar's scroll position can follow the cards one by one.
 */
import Link from "next/link";
import type { TemplateDetail } from "@/lib/templates/templates";
import { templateByline, templateHref } from "./links";
import { TemplatePreview } from "./TemplatePreview";

export function TemplateCard({ id, template, today }: { id: string; template: TemplateDetail; today: string }) {
  return (
    <section id={id} className="scroll-mt-24">
      <Link
        href={templateHref(template.slug)}
        className="surface group grid grid-cols-1 items-center gap-5 overflow-hidden p-3 transition outline-none hover:border-line-strong focus-visible:ring-4 focus-visible:ring-surface-2 sm:grid-cols-[minmax(0,5fr)_minmax(0,4fr)] sm:gap-8 sm:pr-8"
      >
        <div className="overflow-hidden rounded-[var(--radius-md)] bg-bg">
          <TemplatePreview spec={template.spec} today={today} variant="thumb" />
        </div>
        <div className="min-w-0 space-y-2 px-3 pb-3 sm:p-0">
          <h3 className="text-2xl font-normal tracking-tight text-ink">{template.name}</h3>
          <p className="text-sm text-ink-3">{templateByline(template)}</p>
          {template.description && <p className="line-clamp-3 text-sm leading-relaxed text-ink-2">{template.description}</p>}
        </div>
      </Link>
    </section>
  );
}
