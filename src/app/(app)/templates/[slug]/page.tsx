import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { templatesHref } from "@/components/templates/links";
import { TemplateOverview } from "@/components/templates/TemplateOverview";
import { requirePageAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { needsSetup } from "@storelah/shared/templates/spec";
import { templateAppOf } from "@/lib/templates/setup";
import { getTemplate } from "@/lib/templates/templates";
import { TemplateActions } from "./TemplateActions";

export const dynamic = "force-dynamic";

/**
 * The template, if it is one of Storelah's published ones (getTemplate): anyone's own, or one taken off the gallery,
 * reads as none. Gates the page itself, as the layout's gate does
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
 * One template (TemplateOverview), with "Use template", the notice on a template only setup can start, or the way into
 * the reader's own app when they already set it up. Its way back is the templates gallery, and a link to a template that
 * has gone lands there too.
 */
export default async function TemplatePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const template = await readTemplate(slug);
  if (!template) redirect(templatesHref());
  const back = { href: templatesHref(), label: "Back to templates" };
  const yours = await templateAppOf(await currentTenantId(), template.slug, template.spec);

  return (
    <TemplateOverview
      template={template}
      back={back}
      actions={<TemplateActions slug={template.slug} setup={needsSetup(template.spec)} yours={yours} />}
    />
  );
}
