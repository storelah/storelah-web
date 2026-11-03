/**
 * Templates: an app's structure, ready to start from. Only Storelah's own are listed, opened, adopted or set up: the
 * published rows with no tenant, seeded by scripts/templates-seed.ts (docs/architecture/template-foundation.md,
 * "Expenses only"). People no longer publish templates; the rows they published earlier stay, unlisted, and the apps
 * made from any template keep working, as an app never reads its template again.
 *
 * Every read runs inside withTenant, so RLS (drizzle/0000_baseline.sql) applies on top: published rows are readable
 * by all, a tenant writes only its own. Adopting builds the app through applyBlueprint.
 */
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { applyBlueprint } from "@/lib/ai/blueprint";
import { getAppBundle } from "@/lib/apps";
import { withTenant, type Tx } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { NO_WORKSPACE_TENANT_ID } from "@/lib/db/workspace";
import { CLIENT_HEADER } from "@storelah/shared/api/contracts";
import {
  appConfigOf,
  checkTemplateSpec,
  isLayoutFixed,
  needsSetup,
  SETUP_NEEDED_APP_REASON,
  SETUP_NEEDED_WEB_REASON,
  tableRulesOf,
  toBlueprint,
  type TemplateField,
  type TemplateSpec,
} from "./spec";

/** What a template that is not one of Storelah's listed ones answers: one taken off the gallery, or anyone's own. */
export const TEMPLATE_GONE = "That template is no longer available.";

/** The author shown on the defaults. */
export const STORELAH_AUTHOR = "Storelah";

/** A template as listed: everything but the spec, plus a few counts for the card. */
export type TemplateSummary = {
  slug: string;
  name: string;
  description: string;
  /** Who or what it is for, in a line or two; empty when the author gave none (the description stands in). */
  goodFor: string;
  /** One person's use of it, told on its page in place of goodFor; empty for all but Storelah's featured templates. */
  story: string;
  /** Things to say to it, as said: its page's "Say it like this". Empty for all but Storelah's featured templates. */
  examples: string[];
  category: t.TemplateCategory;
  /** One of Storelah's general bases (listed on the Build page), not a specific case. */
  starter: boolean;
  icon: string | null;
  iconColor: string | null;
  color: t.AppColor | null;
  authorName: string;
  /** A Storelah default (no tenant). */
  isDefault: boolean;
  /** Written by the asking tenant: they may publish, unpublish and delete it. */
  isMine: boolean;
  status: t.TemplateStatus;
  adoptCount: number;
  collections: number;
  components: number;
  /** Component types in page order, for a quick "what is in it". */
  componentTypes: string[];
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
};
export type TemplateDetail = TemplateSummary & { spec: TemplateSpec };

export type TemplateResult<T> = { ok: true; value: T } | { ok: false; status: 400 | 404; errors: string[] };

function summary(row: t.Template, tenantId: string): TemplateSummary {
  const spec = row.spec as TemplateSpec;
  return {
    slug: row.slug,
    name: row.name,
    description: row.description,
    goodFor: row.goodFor,
    story: row.story,
    examples: row.examples,
    category: row.category,
    starter: row.starter,
    icon: row.icon,
    iconColor: row.iconColor,
    color: row.color,
    authorName: row.authorName,
    isDefault: row.tenantId === null,
    isMine: row.tenantId !== null && row.tenantId === tenantId,
    status: row.status,
    adoptCount: row.adoptCount,
    collections: spec.collections?.length ?? 0,
    components: spec.components?.length ?? 0,
    componentTypes: (spec.components ?? []).map((c) => c.type),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    publishedAt: row.publishedAt?.toISOString() ?? null,
  };
}

/**
 * A stored spec with every blank field context given its label. Specs saved before the context was mandatory may have
 * blank ones, which the spec check (the blueprint's minLength) now refuses; they still publish and adopt.
 */
function withFieldContexts(spec: TemplateSpec): TemplateSpec {
  if (!Array.isArray(spec?.collections)) return spec;
  return {
    ...spec,
    collections: spec.collections.map((c) => ({
      ...c,
      fields: Array.isArray(c?.fields) ? c.fields.map((f) => (typeof f?.description === "string" && !f.description.trim() ? { ...f, description: f.label } : f)) : c.fields,
    })),
  };
}

const detail = (row: t.Template, tenantId: string): TemplateDetail => ({ ...summary(row, tenantId), spec: withFieldContexts(row.spec as TemplateSpec) });

// ---- export ----------------------------------------------------------------------------------------------------------

const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max).trimEnd() : s);

/** A field's options limited to what a spec allows (a stored row may carry more). */
function fieldOptions(f: t.Field): TemplateField["options"] {
  const o = f.options ?? {};
  return {
    ...(o.choices ? { choices: o.choices.map((c) => ({ value: c.value, label: clip(c.label, 60), ...(c.description ? { description: clip(c.description, 160) } : {}) })) } : {}),
    ...(o.unit ? { unit: clip(o.unit, 20) } : {}),
    ...(o.currency ? { currency: o.currency } : {}),
    ...(o.defaultNow !== undefined ? { defaultNow: o.defaultNow } : {}),
  };
}

/**
 * One of the tenant's apps as a spec: identity, palette, tables, columns and components (configs brought to their
 * latest version, as the page draws them). Never an entry. Components the page cannot draw are left out and named in
 * `skipped`. Null when the app does not exist. The result is checked: `errors` means it would not make a working app.
 * `fixed` says the app's layout is its template's (layout.fixed): the routes then refuse to export it.
 */
export async function exportAppSpec(
  tenantId: string,
  appSlug: string,
): Promise<{ spec: TemplateSpec; errors: string[]; warnings: string[]; skipped: string[]; fixed: boolean } | null> {
  const bundle = await getAppBundle(tenantId, appSlug);
  if (!bundle) return null;
  const { app } = bundle;
  const skipped = bundle.components.filter((c) => !c.valid).map((c) => `${c.type} "${c.title}": ${c.errors.join("; ")}`);
  const spec: TemplateSpec = {
    app: {
      name: clip(app.name, 30),
      slug: clip(app.slug, 40),
      description: clip(app.description, 300),
      ...(app.icon ? { icon: app.icon as TemplateSpec["app"]["icon"] } : {}),
      ...(app.iconColor ? { iconColor: app.iconColor as TemplateSpec["app"]["iconColor"] } : {}),
      color: app.color,
      themed: app.themed,
    },
    collections: bundle.collections.map((c) => ({
      key: c.key,
      label: clip(c.label, 60),
      description: clip(c.description || c.label, 300),
      // A field from before the context was mandatory may have none: its label stands in, as the spec needs one.
      fields: c.fields.map((f) => ({ key: f.key, label: clip(f.label, 60), type: f.type, description: clip(f.description.trim() || f.label, 200), options: fieldOptions(f) })),
    })),
    components: bundle.components
      .filter((c) => c.valid)
      .map((c) => ({ type: c.type as TemplateSpec["components"][number]["type"], version: c.version, title: clip(c.title.trim() || c.type.replace(/_/g, " "), 60), config: c.config })),
  };
  const check = checkTemplateSpec(spec);
  return { spec, errors: check.ok ? [] : check.errors, warnings: check.warnings, skipped, fixed: isLayoutFixed(app.config) };
}

// ---- deleting --------------------------------------------------------------------------------------------------------

/** Deletes one of the tenant's own templates. Apps made from it stay. */
export async function deleteTemplate(tenantId: string, slug: string): Promise<boolean> {
  const rows = await withTenant(tenantId, (tx) =>
    tx.delete(t.templates).where(and(eq(t.templates.slug, slug), eq(t.templates.tenantId, tenantId))).returning({ id: t.templates.id }),
  );
  return rows.length > 0;
}

// ---- reading ---------------------------------------------------------------------------------------------------------

/** Storelah's published templates, in the order they were seeded. `tenantId` is who asks (none: no one). */
export async function listPublished(tenantId: string = NO_WORKSPACE_TENANT_ID): Promise<TemplateSummary[]> {
  return (await publishedRows(tenantId)).map((r) => summary(r, tenantId));
}

/** listPublished with each spec, for a page that draws the templates (the gallery's thumbs). */
export async function listPublishedDetails(tenantId: string = NO_WORKSPACE_TENANT_ID): Promise<TemplateDetail[]> {
  return (await publishedRows(tenantId)).map((r) => detail(r, tenantId));
}

/** Storelah's own and published: the only templates anyone lists, opens, adopts or sets up. */
const storelahListed = and(isNull(t.templates.tenantId), eq(t.templates.status, "published"));

async function publishedRows(tenantId: string): Promise<t.Template[]> {
  const rows = await withTenant(tenantId, (tx) => tx.select().from(t.templates).where(storelahListed));
  return rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

/** One of Storelah's published templates with its spec; null for any other (someone's own, or one off the gallery). */
export async function getTemplate(slug: string, tenantId: string = NO_WORKSPACE_TENANT_ID): Promise<TemplateDetail | null> {
  const [row] = await withTenant(tenantId, (tx) => tx.select().from(t.templates).where(and(eq(t.templates.slug, slug), storelahListed)).limit(1));
  return row ? detail(row, tenantId) : null;
}

// ---- adopting --------------------------------------------------------------------------------------------------------

/** `name`, or "name 2", "name 3"… when the tenant already has an app called that. */
export async function freeAppName(tenantId: string, name: string): Promise<string> {
  const taken = new Set(
    (await withTenant(tenantId, (tx) => tx.select({ name: t.apps.name }).from(t.apps).where(eq(t.apps.tenantId, tenantId)))).map((a) => a.name.trim().toLowerCase()),
  );
  if (!taken.has(name.toLowerCase())) return name;
  for (let n = 2; ; n++) {
    const suffix = ` ${n}`;
    const candidate = `${name.slice(0, 30 - suffix.length).trimEnd()}${suffix}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/**
 * Why a template that only setup builds can't be started here, in the words for who asked: the phone (its `x-client`
 * header says ios or android) is told to update, the web to use the app.
 */
export function setupNeededReason(headers: Headers): string {
  const client = headers.get(CLIENT_HEADER)?.trim().toLowerCase();
  return client === "ios" || client === "android" ? SETUP_NEEDED_APP_REASON : SETUP_NEEDED_WEB_REASON;
}

/**
 * Makes a new app in the tenant's account from one of Storelah's published templates (getTemplate). Same insert as a generated app; the slug and name get a number when already taken. The app
 * keeps its link to the template, the spec's revision and its config, and each table's rules; the spec is the
 * migrated one the check returns. A template with setup is refused with `setupReason`: only its setup route builds
 * it. A published template's adoption count goes up by one. Returns the new app's slug.
 */
export async function adoptTemplate(tenantId: string, slug: string, setupReason = SETUP_NEEDED_WEB_REASON): Promise<TemplateResult<{ slug: string; name: string }>> {
  const template = await getTemplate(slug, tenantId);
  if (!template) return { ok: false, status: 404, errors: [TEMPLATE_GONE] };
  const check = checkTemplateSpec(template.spec);
  if (!check.ok) return { ok: false, status: 400, errors: check.errors };
  const spec = check.spec;
  if (needsSetup(spec)) return { ok: false, status: 400, errors: [setupReason] };
  const name = await freeAppName(tenantId, spec.app.name);
  const blueprint = toBlueprint({ ...spec, app: { ...spec.app, name } });
  const prompt = `Adopted from the template "${template.name}" by ${template.authorName}.${template.description ? ` ${template.description}` : ""}`;
  const app = await applyBlueprint(tenantId, prompt, blueprint, { ...templateLink(slug, spec), color: spec.app.color ?? null, themed: spec.app.themed ?? true });
  await countAdoption(tenantId, slug);
  return { ok: true, value: { slug: app.slug, name } };
}

/** What every app made from a template keeps of it: the link, the revision (a spec with none is its first), the config and the table rules. */
export const templateLink = (slug: string, spec: TemplateSpec) => ({
  templateSlug: slug,
  templateRevision: spec.revision ?? 1,
  config: appConfigOf(spec),
  rules: tableRulesOf(spec),
});

/**
 * The template a build conversation starts from, new or saved, or why it can't: gone (404), or one that only setup
 * builds (400, worded for who asked, as /adopt is). A saved conversation's slug is held to the same rule.
 */
export async function templateForBuild(tenantId: string, slug: string, headers: Headers): Promise<{ ok: true; template: TemplateDetail } | { ok: false; status: 400 | 404; error: string }> {
  const template = await getTemplate(slug, tenantId);
  if (!template) return { ok: false, status: 404, error: "That template is no longer available. Pick another to start." };
  if (needsSetup(template.spec)) return { ok: false, status: 400, error: setupNeededReason(headers) };
  return { ok: true, template };
}

/** One more app made from a published template (the gallery's count): adopting, or a build chat that started from it. */
export async function countAdoption(tenantId: string, slug: string): Promise<void> {
  await withTenant(tenantId, (tx) => tx.execute(sql`select template_adopted(${slug})`));
}
