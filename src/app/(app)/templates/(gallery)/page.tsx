import type { Metadata } from "next";
import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { CategoryChips } from "@/components/templates/CategoryChips";
import { ALL, galleryView, readGallery } from "@/components/templates/gallery";
import { TEMPLATES_INTRO, templatesHref } from "@/components/templates/links";
import { TemplateCard } from "@/components/templates/TemplateCard";
import { NothingYet, PageTitle } from "@/components/ui";
import { requirePageAccess } from "@/lib/access";
import { localToday } from "@/lib/format";

export const metadata: Metadata = { title: "Templates · storelah" };
export const dynamic = "force-dynamic";

/**
 * The template gallery (/templates): ready-made apps to start from, under a line that says what a template is, all
 * drawn the same way (TemplateCard): Storelah's three featured templates (the same set, in the same order, as the Build
 * page's grid). When the reader has templates of their own, "All" and "Yours" chips (`?category=yours`) switch between
 * the three and theirs, drafts included; an old category link falls back to All. Each card opens the template's page
 * (/templates/[slug]), with "Customise template" and "Use template". The components docs (/docs) hang off here.
 */
export default async function TemplatesPage({ searchParams }: PageProps<"/templates">) {
  // The page gates itself: the layout's gate does not run again on a client-side navigation.
  await requirePageAccess();
  const [{ category }, { published, mine }] = await Promise.all([searchParams, readGallery()]);
  const { chips, active, shown } = galleryView(published, mine, typeof category === "string" ? category : ALL);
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
        <NothingYet>No templates here yet.</NothingYet>
      )}
    </div>
  );
}
