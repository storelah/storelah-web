import type { Metadata } from "next";
import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { CategoryChips } from "@/components/templates/CategoryChips";
import { ALL, galleryView, readGallery } from "@/components/templates/gallery";
import { TEMPLATES_INTRO, templatesHref } from "@/components/templates/links";
import { TemplateCard } from "@/components/templates/TemplateCard";
import { DOCS_SHOWN } from "@/app/(app)/docs/shown";
import { NothingYet, PageTitle } from "@/components/ui";
import { requirePageAccess } from "@/lib/access";
import { localToday } from "@/lib/format";

export const metadata: Metadata = { title: "Templates" };
export const dynamic = "force-dynamic";

/**
 * The template gallery (/templates): ready-made apps to start from, under a line that says what a template is, drawn
 * as TemplateCards: Storelah's featured templates, Expenses and To-do. An old category link (`?category=yours` among them) shows
 * the same list. Each card opens the template's page (/templates/[slug]). The components docs (/docs) hang off here
 * while they are shown (DOCS_SHOWN).
 */
export default async function TemplatesPage({ searchParams }: PageProps<"/templates">) {
  // The page gates itself: the layout's gate does not run again on a client-side navigation.
  await requirePageAccess();
  const [{ category }, { published }] = await Promise.all([searchParams, readGallery()]);
  const { chips, active, shown } = galleryView(published, [], typeof category === "string" ? category : ALL);
  const today = localToday();

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <PageTitle sub={TEMPLATES_INTRO}>Templates</PageTitle>
        {DOCS_SHOWN && (
          <Link href="/docs" className="flex items-center gap-1 rounded-[var(--radius-pill)] text-sm text-ink-3 transition-colors outline-none hover:text-ink focus-visible:ring-4 focus-visible:ring-surface-2">
            Components docs
            <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={1.8} />
          </Link>
        )}
      </div>

      {chips.length > 1 && <CategoryChips items={chips} active={active} hrefFor={templatesHref} />}

      {shown.length ? (
        <div className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((t) => (
            <TemplateCard key={t.slug} template={t} today={today} />
          ))}
        </div>
      ) : (
        <NothingYet>No templates here yet.</NothingYet>
      )}
    </div>
  );
}
