import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft02Icon } from "@hugeicons/core-free-icons";
import { AppTile } from "@/components/AppIcon";
import { STARTERS } from "@/components/templates/gallery";
import { TEMPLATE_CATEGORY_LABELS, templateByline, templatesHref } from "@/components/templates/links";
import { TemplateAbout } from "@/components/templates/TemplateAbout";
import { TemplatePreview } from "@/components/templates/TemplatePreview";
import { Eyebrow } from "@/components/ui";
import { pageMember } from "@/lib/access";
import { appIconOf } from "@/lib/app-icons";
import { currentTenantId } from "@/lib/db/tenant";
import { localToday } from "@/lib/format";
import { checkTemplateSpec } from "@/lib/templates/spec";
import { getTemplate } from "@/lib/templates/templates";
import { DraftNote, TemplateActions } from "./TemplateActions";

export const dynamic = "force-dynamic";

/** The template as the reader may see it: published, or their own draft. A visitor reads as no one. */
async function readTemplate(slug: string) {
  const tenantId = (await pageMember()) ? await currentTenantId() : undefined;
  return getTemplate(slug, tenantId);
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const template = await readTemplate((await params).slug);
  return { title: `${template?.name ?? "Template"} · storelah` };
}

/**
 * One template: its name, author and description, the actions that fit the reader ("Use as base", which opens the Build
 * page with it picked, and "Adopt as is"; the author also gets Unpublish and Delete, or Publish while it is a draft), what it is good for, stores and shows
 * (TemplateAbout), and the whole overview drawn from sample data, as an app made from it would look once it has
 * entries. A draft is the publish preview: only its author can open it. A starter's way back is the Build page, where
 * starters are listed.
 */
export default async function TemplatePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const template = await readTemplate(slug);
  if (!template) notFound();
  const draft = template.status === "draft";
  const look = appIconOf({ slug: template.slug, name: template.name, icon: template.icon });
  const back = template.starter
    ? { href: "/build", label: "Back to New app" }
    : template.isMine
      ? { href: templatesHref("yours"), label: "Back to your templates" }
      : { href: templatesHref(), label: "Back to templates" };
  // A template without its own "Good for" line lets its description stand in there rather than say it twice.
  const goodFor = template.goodFor || template.description;

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div className="flex items-start gap-1.5">
          <Link
            href={back.href}
            aria-label={back.label}
            title={back.label}
            className="-ml-1 mr-1 mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface text-ink-2 transition outline-none hover:bg-surface-2 hover:text-ink focus-visible:ring-4 focus-visible:ring-surface-2 sm:mt-1"
          >
            <HugeiconsIcon icon={ArrowLeft02Icon} size={18} strokeWidth={1.8} />
          </Link>
          <span className="mr-1.5 mt-0.5 shrink-0 sm:mt-1">
            <AppTile icon={look.icon} className="w-11" />
          </span>
          <h1 className="min-w-0 text-3xl font-normal tracking-tight text-ink sm:text-4xl">{template.name}</h1>
        </div>
        <div className="max-w-2xl space-y-1">
          <p className="text-sm text-ink-3">
            {draft ? `Draft by ${template.authorName}` : templateByline(template)}
            {" · "}
            <Link href={templatesHref(template.starter ? STARTERS : template.category)} className="transition-colors hover:text-ink">
              {template.starter ? "Starter" : TEMPLATE_CATEGORY_LABELS[template.category]}
            </Link>
          </p>
          {template.goodFor && template.description && <p className="text-base leading-relaxed text-ink-2">{template.description}</p>}
        </div>
        <TemplateActions slug={template.slug} name={template.name} draft={draft} mine={template.isMine} />
      </div>

      <TemplateAbout goodFor={goodFor} spec={template.spec} />

      {draft && <DraftNote slug={template.slug} warnings={checkTemplateSpec(template.spec).warnings} />}

      <div className="space-y-3">
        {!draft && <Eyebrow>Shown with sample entries</Eyebrow>}
        <TemplatePreview spec={template.spec} today={localToday()} memoKey={`${template.slug}@${template.updatedAt}`} />
      </div>
    </div>
  );
}
