import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { templatesHref } from "@/components/templates/links";
import { TemplateOverview } from "@/components/templates/TemplateOverview";
import { requirePageAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { checkTemplateSpec } from "@/lib/templates/spec";
import { FEATURED_TEMPLATE_SLUGS } from "@storelah/shared/templates/gallery";
import { needsSetup } from "@storelah/shared/templates/spec";
import { getTemplate } from "@/lib/templates/templates";
import { DraftNote, TemplateActions } from "./TemplateActions";

export const dynamic = "force-dynamic";

/**
 * The template as the reader may see it: published, or their own draft. Gates the page itself, as the layout's gate does
 * not run again on a client-side navigation.
 */
async function readTemplate(slug: string) {
  await requirePageAccess();
  return getTemplate(slug, await currentTenantId());
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const template = await readTemplate((await params).slug);
  return { title: `${template?.name ?? "Template"} · storelah` };
}

/**
 * One template (TemplateOverview, which the Build page's preview sheet shows too), with the actions that fit the reader
 * ("Customise template", which opens the Build page with it picked, and "Use template", or the notice on a template only
 * setup can start; the author also gets Unpublish and Delete, or Publish while it is a draft). A draft is the publish preview: only its author can open it. A
 * featured template's way back is the Build page, where the featured three are listed; any other (a hidden starter
 * opened from an old link, someone else's template) goes back to the templates gallery, the author's own to theirs.
 */
export default async function TemplatePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const template = await readTemplate(slug);
  if (!template) notFound();
  const draft = template.status === "draft";
  const featured = (FEATURED_TEMPLATE_SLUGS as readonly string[]).includes(template.slug);
  const back = featured
    ? { href: "/build", label: "Back to New app" }
    : template.isMine
      ? { href: templatesHref("yours"), label: "Back to your templates" }
      : { href: templatesHref(), label: "Back to templates" };

  return (
    <TemplateOverview
      template={template}
      back={back}
      actions={<TemplateActions slug={template.slug} name={template.name} draft={draft} mine={template.isMine} setup={needsSetup(template.spec)} />}
      note={draft && <DraftNote slug={template.slug} warnings={checkTemplateSpec(template.spec).warnings} />}
    />
  );
}
