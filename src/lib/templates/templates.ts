/**
 * Templates: an app's structure, shared. A person exports one of their apps as a draft, previews it, publishes it for
 * everyone (under their name) and may unpublish it again; anyone adopts a published template into a new app of their
 * own. Storelah's defaults (tenant_id null) are seeded by scripts/templates-seed.ts, the only writer of a template's
 * story and things to say: a draft or a published template has none.
 *
 * Every read and write runs inside withTenant, so RLS (drizzle/0000_baseline.sql) decides: published rows are
 * readable by all, a tenant writes only its own. Adopting builds the app through applyBlueprint, the same insert a
 * generated app goes through.
 */
import { randomBytes } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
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

/** Whether `value` is one of the categories a template can be filed under. */
export const isTemplateCategory = (value: unknown): value is t.TemplateCategory => (t.TEMPLATE_CATEGORIES as readonly unknown[]).includes(value);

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

/** Defaults first (in the order they were seeded), then the community's, newest published first. */
function byListOrder(a: t.Template, b: t.Template): number {
  if ((a.tenantId === null) !== (b.tenantId === null)) return a.tenantId === null ? -1 : 1;
  if (a.tenantId === null) return a.createdAt.getTime() - b.createdAt.getTime();
  return (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0);
}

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

// ---- drafts and publishing -------------------------------------------------------------------------------------------

/**
 * A user template's slug: its name plus a random suffix, so any number of people can publish a "Gym dashboard"
 * (gym-dashboard-3fa9c1, gym-dashboard-b70e24…) and none can take a default's clean slug. The suffix is drawn again
 * in the rare case it is already taken (createDraft).
 */
function templateSlug(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "template";
  return `${base}-${randomBytes(3).toString("hex")}`;
}

/** Tries for a free slug before giving up: with 16.7M suffixes per name, a second miss is already vanishingly rare. */
const SLUG_TRIES = 5;

/** The name the tenant's owner goes by (auth_users.name), for the author line. */
async function ownerName(tx: Tx): Promise<string | null> {
  const [u] = await tx
    .select({ name: t.authUsers.name })
    .from(t.authUsers)
    .where(eq(t.authUsers.tenantId, sql`current_setting('app.tenant_id', true)::uuid`))
    .orderBy(asc(t.authUsers.createdAt))
    .limit(1);
  return u?.name?.trim() || null;
}

/**
 * Saves a spec as the tenant's draft. Name and description default to the app's; "good for" to none; the category to
 * "other"; the author to `authorName`, else the workspace owner's display name. Refuses a spec with errors or an
 * unknown category. Never a starter (only the seed makes those).
 */
export async function createDraft(
  tenantId: string,
  spec: unknown,
  opts: { name?: string; description?: string; goodFor?: string; category?: t.TemplateCategory; authorName?: string } = {},
): Promise<TemplateResult<TemplateDetail & { warnings: string[] }>> {
  if (opts.category !== undefined && !isTemplateCategory(opts.category)) return { ok: false, status: 400, errors: [`category: one of ${t.TEMPLATE_CATEGORIES.join(", ")}`] };
  const check = checkTemplateSpec(spec);
  if (!check.ok) return { ok: false, status: 400, errors: check.errors };
  const s = check.spec;
  const name = clip(opts.name?.trim() || s.app.name, 60);
  return withTenant(tenantId, async (tx) => {
    const authorName = clip(opts.authorName?.trim() || (await ownerName(tx)) || "Someone", 60);
    const values = {
      tenantId,
      authorName,
      name,
      description: clip(opts.description?.trim() ?? s.app.description, 300),
      goodFor: clip(opts.goodFor?.trim() ?? "", t.TEMPLATE_GOOD_FOR_MAX),
      category: opts.category ?? "other",
      icon: s.app.icon ?? null,
      iconColor: s.app.iconColor ?? null,
      color: s.app.color ?? null,
      spec: s,
      status: "draft" as const,
    };
    // A taken slug skips the row (no error, so the transaction stays usable) and the next suffix is tried.
    for (let i = 0; i < SLUG_TRIES; i++) {
      const [row] = await tx
        .insert(t.templates)
        .values({ ...values, slug: templateSlug(name) })
        .onConflictDoNothing({ target: t.templates.slug })
        .returning();
      if (row) return { ok: true as const, value: { ...detail(row, tenantId), warnings: check.warnings } };
    }
    throw new Error(`templates: no free slug for "${name}" after ${SLUG_TRIES} tries`);
  });
}

/** Lists the template for everyone. The spec is checked again; a draft with errors stays a draft. */
export async function publish(tenantId: string, slug: string): Promise<TemplateResult<TemplateSummary>> {
  return withTenant(tenantId, async (tx) => {
    const [row] = await tx.select().from(t.templates).where(and(eq(t.templates.slug, slug), eq(t.templates.tenantId, tenantId))).limit(1);
    if (!row) return { ok: false as const, status: 404 as const, errors: ["Template not found"] };
    const check = checkTemplateSpec(withFieldContexts(row.spec as TemplateSpec));
    if (!check.ok) return { ok: false as const, status: 400 as const, errors: check.errors };
    const [updated] = await tx
      .update(t.templates)
      .set({ status: "published", publishedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(t.templates.tenantId, tenantId), eq(t.templates.id, row.id)))
      .returning();
    return { ok: true as const, value: summary(updated, tenantId) };
  });
}

/** Takes the template back to draft: no longer listed or adoptable by others. Apps already made from it stay. */
export async function unpublish(tenantId: string, slug: string): Promise<TemplateResult<TemplateSummary>> {
  return withTenant(tenantId, async (tx) => {
    const [updated] = await tx
      .update(t.templates)
      .set({ status: "draft", publishedAt: null, updatedAt: new Date() })
      .where(and(eq(t.templates.slug, slug), eq(t.templates.tenantId, tenantId)))
      .returning();
    return updated ? { ok: true as const, value: summary(updated, tenantId) } : { ok: false as const, status: 404 as const, errors: ["Template not found"] };
  });
}

/** Deletes one of the tenant's own templates. Apps made from it stay. */
export async function deleteTemplate(tenantId: string, slug: string): Promise<boolean> {
  const rows = await withTenant(tenantId, (tx) =>
    tx.delete(t.templates).where(and(eq(t.templates.slug, slug), eq(t.templates.tenantId, tenantId))).returning({ id: t.templates.id }),
  );
  return rows.length > 0;
}

// ---- reading ---------------------------------------------------------------------------------------------------------

/**
 * Every published template: Storelah's defaults first, then the community's, newest first. With `tenantId`, the
 * caller's own are marked `isMine`; without, it reads as no one (published rows only).
 */
export async function listPublished(tenantId: string = NO_WORKSPACE_TENANT_ID): Promise<TemplateSummary[]> {
  return (await publishedRows(tenantId)).map((r) => summary(r, tenantId));
}

/** listPublished with each spec, for a page that draws the templates (the gallery's thumbs). */
export async function listPublishedDetails(tenantId: string = NO_WORKSPACE_TENANT_ID): Promise<TemplateDetail[]> {
  return (await publishedRows(tenantId)).map((r) => detail(r, tenantId));
}

async function publishedRows(tenantId: string): Promise<t.Template[]> {
  const rows = await withTenant(tenantId, (tx) => tx.select().from(t.templates).where(eq(t.templates.status, "published")));
  return rows.sort(byListOrder);
}

/** The tenant's own templates, drafts and published, newest first. */
export async function listMine(tenantId: string): Promise<TemplateSummary[]> {
  return (await mineRows(tenantId)).map((r) => summary(r, tenantId));
}

/** listMine with each spec, for the gallery's "Yours" filter. */
export async function listMineDetails(tenantId: string): Promise<TemplateDetail[]> {
  return (await mineRows(tenantId)).map((r) => detail(r, tenantId));
}

async function mineRows(tenantId: string): Promise<t.Template[]> {
  const rows = await withTenant(tenantId, (tx) => tx.select().from(t.templates).where(eq(t.templates.tenantId, tenantId)));
  return rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/** One template with its spec, if published or the tenant's own. */
export async function getTemplate(slug: string, tenantId: string = NO_WORKSPACE_TENANT_ID): Promise<TemplateDetail | null> {
  const [row] = await withTenant(tenantId, (tx) => tx.select().from(t.templates).where(eq(t.templates.slug, slug)).limit(1));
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
 * Makes a new app in the tenant's account from a template they can see (published, or their own draft, which is how
 * an author tries theirs). Same insert as a generated app; the slug and name get a number when already taken. The app
 * keeps its link to the template, the spec's revision and its config, and each table's rules; the spec is the
 * migrated one the check returns. A template with setup is refused with `setupReason`: only its setup route builds
 * it. A published template's adoption count goes up by one. Returns the new app's slug.
 */
export async function adoptTemplate(tenantId: string, slug: string, setupReason = SETUP_NEEDED_WEB_REASON): Promise<TemplateResult<{ slug: string; name: string }>> {
  const template = await getTemplate(slug, tenantId);
  if (!template) return { ok: false, status: 404, errors: ["Template not found"] };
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
