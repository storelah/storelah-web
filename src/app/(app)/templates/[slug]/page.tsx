import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { templatesHref } from "@/components/templates/links";
import { TemplateOverview } from "@/components/templates/TemplateOverview";
import { requirePageAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { FEATURED_TEMPLATE_SLUGS } from "@storelah/shared/templates/gallery";
import { needsSetup } from "@storelah/shared/templates/spec";
import { getTemplate } from "@/lib/templates/templates";
import { TemplateActions } from "./TemplateActions";

export const dynamic = "force-dynamic";

/**
 * The template, if it is one of Storelah's published ones (getTemplate): anyone's own, or one taken off the gallery,
 * is not found. Gates the page itself, as the layout's gate does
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
 * One template (TemplateOverview), with "Use template", or the notice on a template only setup can start. Its way back
 * is the templates gallery, which the "New app" button opens: a featured template says so ("Back to New app").
 */
export default async function TemplatePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const template = await readTemplate(slug);
  if (!template) notFound();
  const featured = (FEATURED_TEMPLATE_SLUGS as readonly string[]).includes(template.slug);
  const back = { href: templatesHref(), label: featured ? "Back to New app" : "Back to templates" };

  return (
    <TemplateOverview
      template={template}
      back={back}
      actions={<TemplateActions slug={template.slug} setup={needsSetup(template.spec)} />}
    />
  );
}
