import type { Metadata } from "next";
import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { CategoryChips } from "@/components/templates/CategoryChips";
import { ALL, galleryChips, readGallery, splitStarters, STARTERS, YOURS } from "@/components/templates/gallery";
import { templatesHref } from "@/components/templates/links";
import { StarterGrid } from "@/components/templates/StarterCard";
import { TemplateCard } from "@/components/templates/TemplateCard";
import { NothingYet, PageTitle } from "@/components/ui";
import { localToday } from "@/lib/format";
import { isTemplateCategory } from "@/lib/templates/templates";

export const metadata: Metadata = { title: "Templates · storelah" };
export const dynamic = "force-dynamic";

/**
 * The template gallery (/templates): whole apps to start from, Storelah's defaults first, then the community's. Chips
 * filter by category (`?category=`, "All" by default); "Starters" lists Storelah's general bases (also on the Build
 * page) as compact cards, which "All" and the categories leave out; "Yours" lists the reader's own, drafts included,
 * when they have any. Each card opens the template's page (/templates/[slug]) to adopt it. The components docs (/docs)
 * hang off here.
 */
export default async function TemplatesPage({ searchParams }: PageProps<"/templates">) {
  const [{ category }, { published, mine }] = await Promise.all([searchParams, readGallery()]);
  const { specific, starters } = splitStarters(published);
  const chips = galleryChips(specific, mine, { starters: starters.length > 0 });
  const asked = typeof category === "string" ? category : ALL;
  const active = chips.some((c) => c.value === asked) ? asked : ALL;
  const shown = active === YOURS ? mine : isTemplateCategory(active) ? specific.filter((t) => t.category === active) : specific;
  const today = localToday();

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <PageTitle sub="Start an app from one of these. You get its tables and views; the entries are yours to add.">Templates</PageTitle>
        <Link href="/docs" className="flex items-center gap-1 rounded-[var(--radius-pill)] text-sm text-ink-3 transition-colors outline-none hover:text-ink focus-visible:ring-4 focus-visible:ring-surface-2">
          Components docs
          <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={1.8} />
        </Link>
      </div>

      {chips.length > 1 && <CategoryChips items={chips} active={active} hrefFor={templatesHref} />}

      {active === STARTERS ? (
        <div className="space-y-4">
          <p className="max-w-2xl text-sm leading-relaxed text-ink-2">General bases to shape into your own: a table or two with the usual columns and a few overview cards. Rename, add and remove anything once it is yours.</p>
          <StarterGrid starters={starters} />
        </div>
      ) : shown.length ? (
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
