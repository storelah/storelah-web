import type { Metadata } from "next";
import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { CategoryChips } from "@/components/templates/CategoryChips";
import { ALL, galleryChips, readGallery, STARTERS, starterFirst, YOURS } from "@/components/templates/gallery";
import { TEMPLATES_INTRO, templatesHref } from "@/components/templates/links";
import { TemplateCard } from "@/components/templates/TemplateCard";
import { NothingYet, PageTitle } from "@/components/ui";
import { localToday } from "@/lib/format";
import { isTemplateCategory } from "@/lib/templates/templates";

export const metadata: Metadata = { title: "Templates · storelah" };
export const dynamic = "force-dynamic";

/**
 * The template gallery (/templates): whole apps to start from, all drawn the same way (TemplateCard): Storelah's
 * starters first (the same set, in the same order, as the Build page's grid), then its specific templates, then the
 * community's. Chips filter by category (`?category=`, "All" by default); "Starters" narrows to Storelah's general
 * bases; "Yours" lists the reader's own, drafts included, when they have any. Each card opens the template's page
 * (/templates/[slug]), with "Customise template" and "Use template". The components docs (/docs) hang off here.
 */
export default async function TemplatesPage({ searchParams }: PageProps<"/templates">) {
  const [{ category }, { published, mine }] = await Promise.all([searchParams, readGallery()]);
  const listed = starterFirst(published);
  const chips = galleryChips(listed, mine, { starters: listed.some((t) => t.starter) });
  const asked = typeof category === "string" ? category : ALL;
  const active = chips.some((c) => c.value === asked) ? asked : ALL;
  const shown =
    active === YOURS ? mine : active === STARTERS ? listed.filter((t) => t.starter) : isTemplateCategory(active) ? listed.filter((t) => t.category === active) : listed;
  const today = localToday();

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <PageTitle sub={TEMPLATES_INTRO}>Templates</PageTitle>
        <Link href="/docs" className="flex items-center gap-1 rounded-[var(--radius-pill)] text-sm text-ink-3 transition-colors outline-none hover:text-ink focus-visible:ring-4 focus-visible:ring-surface-2">
          Components docs
          <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={1.8} />
        </Link>
      </div>

      {chips.length > 1 && <CategoryChips items={chips} active={active} hrefFor={templatesHref} />}

      {shown.length ? (
        <div className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((t) => (
            <TemplateCard key={t.slug} template={t} today={today} />
          ))}
        </div>
      ) : (
        <NothingYet>Templates people publish from their apps will be listed here.</NothingYet>
      )}
    </div>
  );
}
