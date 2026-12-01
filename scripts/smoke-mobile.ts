/**
 * Mobile API smoke test: the routes the Expo app reads (app-development/01-BACKEND-CONTRACT.md §4.2), over HTTP
 * against a real `next dev`, checked against their shared contracts (packages/shared/src/api/contracts.ts).
 * Mints a session (scripts/dev-session.ts), gives its workspace one app, an entry and a capture, and Storelah one
 * published template under a test slug, starts `next dev` on a free port, then: the proxy's 401, every §4.2 read, the
 * routes a fixed layout refuses, /adopt and the setup route on a template only setup builds, the seed taking the test
 * template off the gallery, the routes of Build and publishing refusing an old phone build in words, /build sending the
 * web to /templates, an entry edit (PATCH /api/records/[id], and no move to another app's table), and last the app's
 * "Delete account" (POST /api/auth/delete-user with `expo-origin: storelah://`), after which the workspace and the user
 * are gone. Before its first web page the account agrees to AI processing (POST /api/me/consent): until then a web
 * page shows the consent screen in place of the app.
 * Needs Postgres and MinIO (docker compose) but no AI keys. Test database only: it refuses anything but localhost:5499.
 */
import "dotenv/config";
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import type { TSchema } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";
import { CLIENT_HEADER, CONTRACTS, type ContractName } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";
import { SIGN_IN_MESSAGE } from "@storelah/shared/api/errors";
import { CONSENT_INTRO } from "@storelah/shared/ai/consent";
import { and, eq } from "drizzle-orm";
import { applyBlueprint } from "@/lib/ai/blueprint";
import { db, pool, withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { ensureWorkspace } from "@/lib/db/workspace";
import { ALL_TEMPLATES as DEFAULT_TEMPLATES } from "../agent/tests/fixtures/templates";
import { STORELAH_AUTHOR, TEMPLATE_GONE, templateLink } from "@/lib/templates/templates";
import { OTHER_APP_TABLE } from "@/lib/record-change";
import { BUILD_ENDED, PUBLISHING_ENDED } from "@/lib/ended";
import { LAYOUT_FIXED_EXPORT_REASON, LAYOUT_FIXED_REASON, SETUP_NEEDED_APP_REASON, SETUP_NEEDED_WEB_REASON, toBlueprint } from "@/lib/templates/spec";
import { COLUMNS_LOCKED_REASON } from "@storelah/shared/records/write-policy";
import { localToday } from "@storelah/shared/format";
import { makeEngineApp } from "../agent/tests/fixtures/engine-app";
import { CATALOGUE_HEADER, CATALOGUE_VERSION } from "@storelah/shared/blocks/catalogue";
import { AINA_ANSWERS, EXPENSES_V2 } from "../packages/shared/test/expenses-v2";
import { mintSession } from "./dev-session";
import { assertTestDatabase } from "./local-only";
import { seedTemplates } from "./templates-seed";

const FIRST_COMPILE_MS = 240_000;
const REQUEST_MS = 120_000;

function expect(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`ok   ${msg}`);
}

function expectShape(name: ContractName, body: unknown, what: string = name) {
  const schema: TSchema = CONTRACTS[name].response;
  if (Value.Check(schema, body)) return console.log(`ok   ${what} matches ${name}`);
  const errors = [...Value.Errors(schema, body)].slice(0, 5).map((e) => `${e.path}: ${e.message}`);
  throw new Error(`FAIL: ${what} does not match ${name}:\n  ${errors.join("\n  ")}`);
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address() as { port: number };
      srv.close(() => resolve(port));
    });
  });
}

/** The server's output with every secret-bearing URL removed, for a failure report. */
function redact(text: string): string {
  let out = text;
  for (const k of ["DATABASE_URL", "DATABASE_DIRECT_URL", "TEST_DATABASE_URL"]) {
    const v = process.env[k];
    if (v) out = out.split(v).join(`<${k}>`);
  }
  return out.replace(/postgres(ql)?:\/\/\S+/g, "<postgres url>");
}

async function main() {
  assertTestDatabase("smoke:mobile");
  const port = await freePort();
  const base = `http://localhost:${port}`;
  // Better Auth checks origins against its base URL: it is this server.
  process.env.BETTER_AUTH_URL = base;

  const email = `smoke-mobile-${randomUUID().slice(0, 8)}@storelah.test`;
  const { userId, cookieHeader } = await mintSession({ email });
  const templateSlug = `smoke-mobile-${randomUUID().slice(0, 8)}`;
  /** Other templates this run publishes, deleted with the first. */
  const extraTemplates: string[] = [];
  let tenantId: string | null = null;
  let server: ChildProcess | null = null;
  let log = "";
  try {
    tenantId = await ensureWorkspace(userId, "Smoke mobile");
    const tpl = DEFAULT_TEMPLATES.find((d) => d.spec.collections.length > 0 && d.spec.components.length > 0) ?? DEFAULT_TEMPLATES[0];
    const { slug } = await applyBlueprint(tenantId, "smoke:mobile", toBlueprint(tpl.spec));
    const tid = tenantId;
    const { collectionId, recordId, textKey } = await withTenant(tid, async (tx) => {
      const [col] = await tx.select({ id: t.collections.id }).from(t.collections).where(eq(t.collections.tenantId, tid)).limit(1);
      const [rec] = await tx.insert(t.records).values({ tenantId: tid, collectionId: col.id, data: {}, source: "form" }).returning({ id: t.records.id });
      await tx.insert(t.captures).values({ tenantId: tid, kind: "text", transcript: "smoke entry", status: "saved", collectionId: col.id });
      const [text] = await tx.select({ key: t.fields.key }).from(t.fields).where(and(eq(t.fields.collectionId, col.id), eq(t.fields.type, "text"))).limit(1);
      return { collectionId: col.id, recordId: rec.id, textKey: text?.key ?? null };
    });
    // One published template with no tenant, as scripts/templates-seed.ts once wrote the others, under a test slug.
    await db.insert(t.templates).values({
      slug: templateSlug,
      tenantId: null,
      publishedAt: new Date(),
      name: tpl.name,
      description: tpl.description,
      goodFor: tpl.goodFor,
      story: tpl.story ?? "",
      examples: tpl.examples ?? [],
      category: tpl.category,
      starter: tpl.starter ?? false,
      icon: tpl.spec.app.icon ?? null,
      iconColor: tpl.spec.app.iconColor ?? null,
      color: tpl.spec.app.color ?? null,
      spec: tpl.spec,
      status: "published",
      authorName: STORELAH_AUTHOR,
    });

    server = spawn("node_modules/.bin/next", ["dev", "-p", String(port)], {
      env: { ...process.env, PORT: String(port), NEXT_TELEMETRY_DISABLED: "1" },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    // A spawn failure (no next binary) arrives as an "error" event, which would otherwise crash past the cleanup.
    let spawnError: Error | null = null;
    server.once("error", (e) => (spawnError = e));
    const keep = (b: Buffer) => (log = (log + b.toString()).slice(-20_000));
    server.stdout?.on("data", keep);
    server.stderr?.on("data", keep);

    const deadline = Date.now() + FIRST_COMPILE_MS;
    for (;;) {
      const up = await fetch(`${base}/api/health`).then((r) => r.ok, () => false);
      if (up) break;
      if (spawnError) throw new Error(`next dev did not start: ${(spawnError as Error).message}`);
      if (server.exitCode !== null) throw new Error(`next dev exited (${server.exitCode}) before answering`);
      if (Date.now() > deadline) throw new Error(`next dev did not answer /api/health within ${FIRST_COMPILE_MS / 1000}s`);
      await new Promise((r) => setTimeout(r, 1000));
    }
    expect(true, `next dev answers /api/health on a free port`);

    const call = async (path: string, init: RequestInit & { anonymous?: boolean } = {}) => {
      const headers = new Headers(init.headers);
      headers.set(CLIENT_HEADER, "ios");
      if (!init.anonymous) headers.set("cookie", cookieHeader);
      const res = await fetch(`${base}${path}`, { ...init, headers, signal: AbortSignal.timeout(REQUEST_MS) });
      const text = await res.text();
      let body: unknown = text;
      try {
        body = JSON.parse(text);
      } catch {}
      return { status: res.status, body };
    };
    const get = async (name: ContractName, path: string, init: RequestInit = {}) => {
      const res = await call(path, init);
      expect(res.status === 200, `GET ${path} is 200${res.status === 200 ? "" : ` (got ${res.status})`}`);
      expectShape(name, res.body, `GET ${path}`);
      return res.body as never;
    };

    // The proxy: no session cookie, no API.
    for (const path of [routes.apps(), routes.me()]) {
      const res = await call(path, { anonymous: true });
      expect(res.status === 401 && (res.body as { error?: string }).error === SIGN_IN_MESSAGE, `GET ${path} without a session is 401 "${SIGN_IN_MESSAGE}"`);
    }

    const me = (await get("me", routes.me())) as { admitted: boolean; user: { id: string; email: string } };
    expect(me.admitted && me.user.id === userId && me.user.email === email, "/api/me is the minted, admitted user");

    const apps = (await get("apps", routes.apps())) as { apps: { slug: string }[] };
    expect(apps.apps.some((a) => a.slug === slug), "/api/apps lists the workspace's app");
    const bundle = (await get("app", routes.app(slug))) as { components: { id: string; type: string }[] };
    expect((await call(routes.app(`no-such-${randomUUID().slice(0, 8)}`))).status === 404, "an unknown app slug is 404");
    await get("appSpec", routes.appSpec(slug));
    await get("appData", routes.appData(slug));
    // The money routes, on an app made with the engine: its facts, a change sent twice that writes once, a refusal in words.
    const money = await makeEngineApp(tid, localToday());
    const { facts } = (await get("money", routes.money(money.slug))) as { facts: { sources: { id: string; nextNatural: string }[] } };
    expect(facts.sources[0]?.id === money.salaryId, "/api/apps/[slug]/money has the Salary");
    expect((await call(routes.money(slug))).status === 404, "an app with no money engine has no money route");
    const numbers = (command: unknown) =>
      call(routes.numbers(money.slug), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ command }) });
    const keepMore = { kind: "changeSave", from: facts.sources[0].nextNatural, save: 30_000 };
    for (const changed of [true, false]) {
      const res = await numbers(keepMore);
      expect(res.status === 200 && (res.body as { changed?: boolean }).changed === changed, `POST ${routes.numbers(money.slug)} is 200, changed ${changed}${res.status === 200 ? "" : ` (got ${res.status})`}`);
      expectShape("numbers", res.body, `POST ${routes.numbers(money.slug)}`);
    }
    const refused = await numbers({ kind: "deleteRow", table: "plan", id: money.planId });
    expect(refused.status === 409 && typeof (refused.body as { error?: unknown }).error === "string", "deleting the first Plan row is 409 in words");
    expect((await numbers({ kind: "dropTable" })).status === 400, "a body that is no change is 400");
    // A fixed layout (layout.fixed): every route that would change the app's structure or export it refuses in words.
    const gym = DEFAULT_TEMPLATES.find((d) => d.slug === "exercise")!.spec;
    const fixedSpec = { ...gym, layout: { ...gym.layout, fixed: true } };
    const fixed = await applyBlueprint(tid, "smoke:mobile fixed", toBlueprint(fixedSpec), templateLink("exercise", fixedSpec));
    const fixedBundle = (await get("app", routes.app(fixed.slug))) as { app: { templateSlug?: string | null }; components: { id: string }[]; collections: { id: string; fields: { id: string }[] }[] };
    expect(fixedBundle.app.templateSlug === "exercise", "/api/apps/[slug] has the app's template link");
    // As this build calls a template, with the catalogue it draws: one that sends none is shown no Expenses at all (below).
    const asThisBuild = (init: RequestInit = {}): RequestInit => ({ ...init, headers: { ...(init.headers as Record<string, string>), [CATALOGUE_HEADER]: String(CATALOGUE_VERSION) } });
    const json = (method: string, body?: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const [fixedCol] = fixedBundle.collections;
    const refusals: [string, RequestInit, string][] = [
      [routes.views(fixed.slug), json("POST", { title: "Mine", config: { collection: "lifts", wide: false, queries: [{ name: "n", kind: "value", aggregate: "count" }], blocks: [{ type: "stat", label: "N", value: { query: "n" } }] } }), LAYOUT_FIXED_REASON],
      [routes.component(fixedBundle.components[0].id), json("DELETE"), LAYOUT_FIXED_REASON],
      [routes.componentOrder(fixed.slug), json("PUT", { ids: fixedBundle.components.map((c) => c.id).reverse() }), LAYOUT_FIXED_REASON],
      [routes.fields(fixedCol.id), json("POST", { label: "Mood", type: "text", description: "How it felt" }), COLUMNS_LOCKED_REASON],
      [routes.field(fixedCol.id, fixedCol.fields[0].id), json("PATCH", { description: "Another line" }), COLUMNS_LOCKED_REASON],
      [routes.field(fixedCol.id, fixedCol.fields[0].id), json("DELETE"), COLUMNS_LOCKED_REASON],
      [routes.appSpec(fixed.slug), { method: "GET" }, LAYOUT_FIXED_EXPORT_REASON],
    ];
    for (const [path, init, reason] of refusals) {
      const res = await call(path, init);
      expect(res.status === 400 && (res.body as { error?: string }).error === reason, `${init.method} ${path} on a fixed layout is 400 "${reason}"${res.status === 400 ? "" : ` (got ${res.status})`}`);
    }
    // A template only setup builds: /adopt refuses it in the phone's words.
    const expensesSlug = `smoke-expenses-${randomUUID().slice(0, 8)}`;
    await db.insert(t.templates).values({ slug: expensesSlug, tenantId: null, publishedAt: new Date(), name: "Expenses", description: "", goodFor: "", category: "money", spec: EXPENSES_V2, status: "published", authorName: STORELAH_AUTHOR });
    extraTemplates.push(expensesSlug);
    const adoptSetup = await call(routes.templateAdopt(expensesSlug), asThisBuild(json("POST")));
    expect(adoptSetup.status === 400 && (adoptSetup.body as { error?: string }).error === SETUP_NEEDED_APP_REASON, `POST ${routes.templateAdopt(expensesSlug)} is 400 "${SETUP_NEEDED_APP_REASON}"`);
    // Its setup route instead: a new app from the answers, the same one for a replayed key, and a refusal with its step.
    const clientKey = `smoke-${randomUUID()}`;
    const setup = (answers: unknown, key = clientKey) => call(routes.templateSetup(expensesSlug), asThisBuild(json("POST", { answers, clientKey: key })));
    const madeSetup = await setup(AINA_ANSWERS);
    expect(madeSetup.status === 201, `POST ${routes.templateSetup(expensesSlug)} is 201${madeSetup.status === 201 ? "" : ` (got ${madeSetup.status})`}`);
    expectShape("templateSetup", madeSetup.body, `POST ${routes.templateSetup(expensesSlug)}`);
    const setupSlug = (madeSetup.body as { slug: string }).slug;
    const replayed = await setup(AINA_ANSWERS);
    expect(replayed.status === 200 && (replayed.body as { slug?: string }).slug === setupSlug, "the same clientKey again is 200 with the same app");
    const short = await setup({ ...AINA_ANSWERS, salary: 2000 }, `smoke-${randomUUID()}`);
    expect(short.status === 400 && (short.body as { step?: string }).step === "commits", "answers that leave nothing are 400 with the step to go back to");
    const twice = await setup(AINA_ANSWERS, `smoke-${randomUUID()}`);
    expect(twice.status === 409 && (twice.body as { slug?: string }).slug === setupSlug, "a template already set up is 409 with the app's slug");
    const page = (await get("template", routes.template(expensesSlug), asThisBuild())) as { yours?: { slug: string } | null };
    expect(page.yours?.slug === setupSlug, "the template's page names the app set up from it");
    const setupMoney = (await get("money", routes.money(setupSlug))) as { facts: { moneyIn: { what: string }[]; sources: { name: string }[] } };
    expect(setupMoney.facts.moneyIn.length === 1 && setupMoney.facts.moneyIn[0].what === "Salary", "the set-up app has her last payday's Salary row");
    // Its cards: every one drawn, Home's alone with its current page, and one page of a pager by its key.
    type Results = { components: Record<string, { ok: boolean; data?: { pages?: Record<string, unknown> } }> };
    const cards = (await get("appData", routes.appData(setupSlug))) as Results;
    const all = Object.values(cards.components);
    expect(all.length === 5 && all.every((c) => c.ok) && all.filter((c) => c.data?.pages).length === 4, "the set-up app's five cards load, its four pagers with their pages");
    const homeCards = (await get("appData", routes.appData(setupSlug, { surface: "home" }))) as Results;
    const homeOnly = Object.values(homeCards.components);
    expect(
      homeOnly.length === 3 && homeOnly.filter((c) => c.data?.pages).every((c) => Object.keys(c.data!.pages!).length === 1),
      "?surface=home sends the pay month's sentence, Today, and Daily spending, each pager with its current page only",
    );
    const pagerId = Object.keys(cards.components).find((id) => !(id in homeCards.components))!;
    const onePage = (await get("componentData", routes.componentData(pagerId, { page: 0 }))) as { data: { pages: Record<string, unknown> } };
    expect(Object.keys(onePage.data.pages).join() === "0", "?page=0 sends that page alone");
    const noPage = await call(routes.componentData(pagerId, { page: 99 }));
    expect(noPage.status === 404, `GET ${routes.componentData(pagerId, { page: 99 })} is 404 (got ${noPage.status})`);

    // The web asks first: until the account agrees, a web page is the consent screen and not the app; then the app.
    // What is drawn, without the scripts: Next still sends the page's render in its payload, but nothing mounts it.
    const appsPage = async () => String((await call("/apps")).body).replace(/<script\b[\s\S]*?<\/script>/g, "");
    const asked = await appsPage();
    expect(
      asked.includes("Before you start") && asked.includes(CONSENT_INTRO) && !asked.includes('aria-label="Main"') && !asked.includes("Your apps"),
      "before agreeing, a web page shows the consent words and not the app",
    );
    const agreed = await call(routes.meConsent(), json("POST"));
    expect(agreed.status === 200, `POST ${routes.meConsent()} is 200${agreed.status === 200 ? "" : ` (got ${agreed.status})`}`);
    expectShape("meConsent", agreed.body, `POST ${routes.meConsent()}`);
    const opened = await appsPage();
    expect(opened.includes('aria-label="Main"') && opened.includes("Your apps") && !opened.includes(CONSENT_INTRO), "after agreeing, the same web page shows the app");

    // The web's way in: their own app, or the notice, in place of Use and Customise.
    const webPage = await call(`/templates/${expensesSlug}`);
    expect(
      webPage.status === 200 &&
        String(webPage.body).includes(`/apps/${setupSlug}`) &&
        String(webPage.body).includes("Open ") &&
        !String(webPage.body).includes(SETUP_NEEDED_WEB_REASON) &&
        !String(webPage.body).includes("Use template") &&
        !String(webPage.body).includes("Customise template"),
      "the web's template page opens the app set up from it, in place of the notice, Use and Customise",
    );
    await seedTemplates({ log: false });
    const published = String((await call("/templates/personal-finance")).body);
    expect(published.includes(SETUP_NEEDED_WEB_REASON) && published.includes("RM 3,300") && !published.includes("**"), "the published Expenses' page has the notice and its story, its figures in bold");
    const gallery = await call("/templates");
    expect(gallery.status === 200, `the web's gallery draws Expenses' card (got ${gallery.status})`);
    // The web's app page is its data (src/app/(app)/apps/[slug]/page.tsx): the header with a tab per table, and the shown
    // table alone, read only: no Add, no row to select, no Structure (an old ?view= link draws the first table).
    const webApp = async (query: string) => {
      const res = await call(`/apps/${setupSlug}${query}`);
      // What is drawn, without the scripts (their payload repeats the page's words) or React's text-node markers.
      const html = String(res.body).replace(/<script\b[\s\S]*?<\/script>/g, "").replace(/<!-- -->/g, "");
      const picked = html.match(/aria-selected="true"[^>]*>([\s\S]*?)<\/button>/)?.[1].replace(/<[^>]+>/g, "") ?? "";
      return { status: res.status, html, tabs: html.split('role="tab"').length - 1, picked };
    };
    const webFirst = await webApp("?view=data");
    expect(
      webFirst.status === 200 && webFirst.html.includes(`data-bin-target="${setupSlug}"`) && webFirst.tabs === 4 && webFirst.picked === "Spending",
      `the web's app page has its header and a tab per table, Spending picked (got ${webFirst.status}, ${webFirst.tabs} tabs, "${webFirst.picked}")`,
    );
    expect(
      webFirst.html.includes("<table") &&
        webFirst.html.includes('placeholder="Search Spending"') &&
        webFirst.html.split("aria-selected=").length - 1 === webFirst.tabs &&
        !webFirst.html.includes("+ Add entry") &&
        !webFirst.html.includes("Delete this app"),
      "the web's table is read only: a search, no Add, no row to select, no Structure",
    );
    const webMoneyIn = await webApp("?t=income");
    expect(webMoneyIn.picked === "Money in" && webMoneyIn.html.includes(">Salary<"), `?t=income draws Money in, the app's Salary in it (got "${webMoneyIn.picked}")`);
    const setupBundle = (await get("app", routes.app(setupSlug))) as { collections: { id: string; key: string }[] };
    const webIncome = setupBundle.collections.find((c) => c.key === "income")!;
    const typedIn = await call(routes.records(), json("POST", { collectionId: webIncome.id, data: { source: "Tutoring", amount: 300, date: "2026-10-01" } }));
    expect(typedIn.status === 200, `a typed Money in row is 200 (got ${typedIn.status})`);
    const webFound = await webApp("?t=income&q=Tutoring");
    expect(webFound.html.includes(">Tutoring<") && !webFound.html.includes(">Salary<") && webFound.html.includes(">1 entry<"), "the web's search finds the typed row, and counts it");
    // Plan's Until is the engine's ("Ongoing"): its search matches the words the table shows.
    const webPlan = await webApp("?t=plan&q=ongoing");
    expect(webPlan.picked === "Plan" && webPlan.html.includes(">Ongoing<") && webPlan.html.includes(">1 entry<"), "the web's search on Plan finds the words its computed columns show");
    expect((await webApp("?view=structure")).picked === "Spending", "an old ?view=structure link draws the first table");
    // The rows route's filters and order (the web's Load more once a column is picked, so no order=added, which would
    // override sort): food only, the biggest first, and how many match. Neither newest first (the table's own order, all
    // on one day) nor oldest first gives that order, so only a sort that works passes.
    const webSpending = setupBundle.collections.find((c) => c.key === "expenses")!;
    for (const [item, amount, category] of [["Durian", 30, "food"], ["Grab", 5, "transport"], ["Teh tarik", 3, "food"], ["Nasi lemak", 12, "food"]] as const) {
      const spent = await call(routes.records(), json("POST", { collectionId: webSpending.id, data: { item, amount, category } }));
      expect(spent.status === 200, `a typed spend is 200 (got ${spent.status})`);
    }
    const narrowedPath = routes.collectionRows(webSpending.id, { f: ["category:food"], sort: "amount:desc" });
    const narrowed = (await get("collectionRows", narrowedPath)) as { rows: { data: { item?: string } }[]; matched?: number };
    expect(
      narrowed.rows.map((r) => r.data.item).join() === "Durian,Nasi lemak,Teh tarik" && narrowed.matched === 3,
      `the rows route's f and sort narrow and order the page, and say how many match (got ${narrowed.rows.map((r) => r.data.item).join()}, ${narrowed.matched})`,
    );

    const comp = bundle.components.find((c) => c.type !== "form") ?? bundle.components[0];
    expect(comp, "the app has a component");
    await get("componentData", routes.componentData(comp.id));
    const summary = (await get("collectionSummary", routes.collectionSummary(collectionId))) as { total: number };
    expect(summary.total >= 1, "the table summary counts the entry");
    // What an old phone build still calls: Build's and publishing's routes refuse it in words, which it shows.
    const ended: [string, RequestInit, string][] = [
      [routes.build(), json("POST", { messages: [] }), BUILD_ENDED],
      [routes.conversations(), { method: "GET" }, BUILD_ENDED],
      [routes.conversation(randomUUID()), { method: "GET" }, BUILD_ENDED],
      [routes.models(), { method: "GET" }, BUILD_ENDED],
      ["/api/apps/generate", json("POST", { prompt: "A water tracker" }), BUILD_ENDED],
      [`/api/apps/${encodeURIComponent(slug)}/views/design`, json("POST", { request: "A chart of my sets each week" }), BUILD_ENDED],
      [routes.templates(), json("POST", { appSlug: slug }), PUBLISHING_ENDED],
      [routes.templatePublish("personal-finance"), json("POST"), PUBLISHING_ENDED],
      [routes.templateUnpublish("personal-finance"), json("POST"), PUBLISHING_ENDED],
    ];
    for (const [path, init, error] of ended) {
      const res = await call(path, init);
      expect(res.status === 410 && (res.body as { error?: string }).error === error, `${init.method} ${path} is 410 "${error}"${res.status === 410 ? "" : ` (got ${res.status})`}`);
    }
    const toTemplates = await fetch(`${base}/build?template=exercise`, { headers: { cookie: cookieHeader }, redirect: "manual" });
    expect([307, 308].includes(toTemplates.status) && new URL(toTemplates.headers.get("location") ?? "", base).pathname === "/templates", `/build sends the web to /templates (got ${toTemplates.status})`);
    const landsOn = async (path: string) => {
      const res = await fetch(`${base}${path}`, { headers: { cookie: cookieHeader }, redirect: "manual" });
      return [307, 308].includes(res.status) ? new URL(res.headers.get("location") ?? "", base).pathname : `status ${res.status}`;
    };
    const fromChats = await landsOn("/chats");
    expect(fromChats === "/apps", `/chats sends the web to /apps (got ${fromChats})`);
    const fromGone = await landsOn("/templates/exercise");
    expect(fromGone === "/templates", `a template that has gone sends the web to the gallery (got ${fromGone})`);
    const templates = (await get("templates", routes.templates({ detail: true }))) as { templates: { slug: string; spec?: unknown }[] };
    expect(templates.templates.every((x) => x.spec !== undefined), "?detail=1 gives every template its spec");
    // A build that sends no x-catalogue knows no blocks: nothing it is sent needs them, Expenses included.
    const sent = templates.templates as { slug: string; minCatalogue?: number }[];
    expect(sent.every((x) => (x.minCatalogue ?? 0) === 0) && !sent.some((x) => x.slug === expensesSlug), "without x-catalogue, no template that needs the block catalogue is listed");
    const knowing = await call(routes.templates({ detail: true }), { headers: { [CATALOGUE_HEADER]: String(CATALOGUE_VERSION) } });
    const knowingList = (knowing.body as { templates?: { minCatalogue?: number }[] }).templates ?? [];
    expect(knowing.status === 200 && knowingList.length >= sent.length && knowingList.every((x) => (x.minCatalogue ?? 0) <= CATALOGUE_VERSION), `x-catalogue: ${CATALOGUE_VERSION} lists what that catalogue can run`);
    // The detail list comes from Next's data cache (src/lib/templates/cache.ts), which can outlive a run: the plain list
    // is read per request. After the seed it is Expenses and To-do: the test template is off the gallery, and gone.
    // An old build (no x-catalogue) can't run either: an empty list, not an error. One that draws catalogue 4 runs
    // neither (both need 5); one that knows the whole catalogue, both.
    const plainOld = (await get("templates", routes.templates())) as { templates: { slug: string }[] };
    expect(plainOld.templates.length === 0, `/api/templates without x-catalogue is an empty list (got ${plainOld.templates.map((x) => x.slug).join()})`);
    const listedFor = async (catalogue: number) => {
      const res = await call(routes.templates(), { headers: { [CATALOGUE_HEADER]: String(catalogue) } });
      return res.status === 200 ? (res.body as { templates: { slug: string }[] }).templates.map((x) => x.slug).join() : `status ${res.status}`;
    };
    const plain = await listedFor(CATALOGUE_VERSION);
    expect(plain === "personal-finance,todo", `/api/templates lists Expenses and To-do (got ${plain})`);
    const olderBuild = await listedFor(4);
    expect(olderBuild === "", `x-catalogue: 4 lists neither Expenses nor To-do (got ${olderBuild})`);
    await get("template", routes.template("personal-finance"), asThisBuild());
    const gone = await call(routes.template(templateSlug));
    expect(gone.status === 404 && (gone.body as { error?: string }).error === TEMPLATE_GONE, `GET ${routes.template(templateSlug)}, taken off the gallery, is 404 "${TEMPLATE_GONE}"`);
    const log1 = (await get("captures", routes.captures())) as { rows: { transcript: string }[]; now?: string };
    expect(typeof log1.now === "string" && log1.rows.some((r) => r.transcript === "smoke entry"), "/api/captures has the capture and the server's now");
    // Notifications: the capture and the money app's line in one list, the line at its row's date.
    const salaryRow = money.salaryRows[money.salaryRows.length - 1];
    await withTenant(tid, (tx) => tx.insert(t.notices).values({ tenantId: tid, appId: money.appId, kind: "row_added", recordId: salaryRow.id, actor: "app" }), { actor: "app" });
    const feed = (await get("notifications", routes.notifications())) as { rows: { type: string; transcript?: string; text?: string; date?: string }[]; unsaved?: number };
    expect(feed.rows.some((r) => r.type === "capture" && r.transcript === "smoke entry"), "/api/notifications has the capture");
    expect(
      feed.rows.some((r) => r.type === "notice" && r.text === "RM 3,300 Salary added" && r.date === salaryRow.natural) && typeof feed.unsaved === "number",
      "/api/notifications has the Salary line at its row's date, and the unsaved count",
    );
    // Home's apps page: what the apps' notification rules hold now, and a card per app (docs/architecture/notifications.md).
    const now = (await get("homeNow", routes.homeNow())) as { day: string; entries: unknown[]; cards: { appSlug: string }[] };
    expect(now.cards.some((c) => c.appSlug === money.slug), "/api/home/now has a card for each app");

    // PATCH /api/records/[id]: a partial edit is merged and checked; unknown keys alone change nothing; another id is 404.
    // GET reads it back by its id.
    expect(textKey, "the smoke table has a text field to edit");
    const patch = (id: string, data: unknown, collectionId?: string) =>
      call(routes.record(id), { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ data, collectionId }) });
    const edited = await patch(recordId, { [textKey]: "smoke edit" });
    expect(edited.status === 200, `PATCH ${routes.record(recordId)} is 200${edited.status === 200 ? "" : ` (got ${edited.status})`}`);
    expectShape("recordUpdate", edited.body, `PATCH ${routes.record(recordId)}`);
    const [saved] = await withTenant(tid, (tx) => tx.select({ data: t.records.data }).from(t.records).where(eq(t.records.id, recordId)));
    expect((saved?.data as Record<string, unknown> | undefined)?.[textKey] === "smoke edit", "the edit is saved");
    const nothing = await patch(recordId, { no_such_field: 1 });
    expect(nothing.status === 400, "a PATCH with no field of the table is 400");
    expectShape("recordUpdate", nothing.body, "PATCH with no field");
    expect((await patch(randomUUID(), { [textKey]: "x" })).status === 404, "PATCH of an unknown entry is 404");
    // GET /api/records/[id]: the entry by its id, as saved, with its table; another id is 404.
    const one = (await get("recordGet", routes.record(recordId))) as { collectionId: string; row: { data: Record<string, unknown> } };
    expect(one.collectionId === collectionId && one.row.data[textKey] === "smoke edit", "GET /api/records/[id] reads the entry as saved, with its table");
    expect((await call(routes.record(randomUUID()))).status === 404, "GET of an unknown entry is 404");
    // A move goes only to another table of the entry's own app: the fixed Gym is another app.
    const elsewhere = await patch(recordId, {}, fixedCol.id);
    expect(elsewhere.status === 400 && (elsewhere.body as { errors?: string[] }).errors?.[0] === OTHER_APP_TABLE, `PATCH with another app's table is 400 "${OTHER_APP_TABLE}"`);
    expectShape("recordUpdate", elsewhere.body, "PATCH to another app's table");

    // Delete account, as the app does it: Better Auth's endpoint, through the expo() origin check.
    const del = await call(routes.auth("delete-user"), {
      method: "POST",
      headers: { "content-type": "application/json", "expo-origin": "storelah://" },
      body: JSON.stringify({}),
    });
    expect(del.status === 200 && (del.body as { success?: boolean }).success === true, `POST /api/auth/delete-user is 200 success${del.status === 200 ? "" : ` (got ${del.status})`}`);
    const [tenantRow] = await db.select({ id: t.tenants.id }).from(t.tenants).where(eq(t.tenants.id, tenantId)).limit(1);
    const [userRow] = await db.select({ id: t.authUsers.id }).from(t.authUsers).where(eq(t.authUsers.id, userId)).limit(1);
    expect(!tenantRow && !userRow, "the workspace and the user are gone");
    expect((await call(routes.me())).status === 401, "the deleted user's cookie gets 401 from /api/me");
    tenantId = null;
    console.log("\nsmoke:mobile passed");
  } catch (e) {
    if (log) console.error(`--- next dev output (last lines) ---\n${redact(log).split("\n").slice(-60).join("\n")}`);
    throw e;
  } finally {
    if (server?.pid && server.exitCode === null) {
      const gone = new Promise((r) => server?.once("exit", r));
      try {
        process.kill(-server.pid, "SIGTERM");
      } catch {}
      await Promise.race([gone, new Promise((r) => setTimeout(r, 10_000))]);
      try {
        process.kill(-server.pid, "SIGKILL");
      } catch {}
    }
    // A failed run leaves nothing behind either.
    await db.delete(t.templates).where(eq(t.templates.slug, templateSlug));
    for (const slug of extraTemplates) await db.delete(t.templates).where(eq(t.templates.slug, slug));
    if (tenantId) await db.delete(t.tenants).where(eq(t.tenants.id, tenantId));
    await db.delete(t.authUsers).where(eq(t.authUsers.id, userId));
  }
}

main()
  .catch((e) => {
    console.error(redact((e as Error).message));
    process.exitCode = 1;
  })
  .finally(() => pool.end());
