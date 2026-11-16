// Every TanStack Query key in the app, so invalidation and cache wipes spell them one way. A key that takes filters
// keeps them last, so `qk.app(slug)` is a prefix of `qk.appData(slug, f)` and invalidating the app refetches its data.
type Filters = readonly string[] | undefined;

export const qk = {
  me: ["me"] as const,
  apps: ["apps"] as const,
  app: (slug: string) => ["apps", slug] as const,
  appData: (slug: string, f?: Filters, surface?: "home") =>
    (surface ? ["apps", slug, "data", f ?? [], surface] : ["apps", slug, "data", f ?? []]) as readonly unknown[],
  /** One page of a `blocks` card's pager, under the app so a refresh of the app refetches it. */
  blocksPage: (slug: string, id: string, key: number | string) => ["apps", slug, "blocks", id, String(key)] as const,
  /** A money app's facts (GET /api/apps/:slug/money), under the app so a change to its numbers refetches them. */
  money: (slug: string) => ["apps", slug, "money"] as const,
  /** Prefix of everything cached for every component. */
  components: ["components"] as const,
  /** Prefix of everything cached for one component (its data and its table rows). */
  component: (id: string) => ["components", id] as const,
  componentData: (id: string, f?: Filters) => ["components", id, "data", f ?? []] as const,
  componentRows: (id: string, f?: Filters) => ["components", id, "rows", f ?? []] as const,
  /**
   * An Upcoming card's open entries paged from the start (GET /api/components/:id/upcoming): Home's to-do list. Keyed by
   * the card alone, never by its last row, so a row checked off on the card keeps the pages already loaded.
   */
  componentUpcoming: (id: string) => ["components", id, "upcoming"] as const,
  /** Prefix of everything cached for every collection. */
  collections: ["collections"] as const,
  /** Prefix of everything cached for one collection (its "My data" rows and its summary). */
  collection: (id: string) => ["collections", id] as const,
  collectionRows: (id: string) => ["collections", id, "rows"] as const,
  /** One entry read by its id (GET /api/records/:id), under its table so a change to the table reads it again. */
  collectionRecord: (id: string, recordId: string) => ["collections", id, "record", recordId] as const,
  collectionSummary: (id: string) => ["collections", id, "summary"] as const,
  /** Prefix of every capture log (all apps' and each app's). */
  captureLogs: ["captures"] as const,
  captures: (o: { app?: string | null } = {}) => ["captures", o.app ?? null] as const,
  /** Notifications: the capture log and the money engine's lines, under the logs so whatever refreshes one refreshes it. */
  notifications: ["captures", "notifications"] as const,
  /** One capture as GET /api/captures/:id shows it (the held sheet, the capture detail). */
  capture: (id: string) => ["capture", id] as const,
  /** Prefix of every templates query: the gallery lists and each template. */
  templates: ["templates"] as const,
  templateLists: ["templates", "list"] as const,
  templateList: (o: { detail?: boolean } = {}) => ["templates", "list", o.detail ? "detail" : "summary"] as const,
  template: (slug: string) => ["templates", "one", slug] as const,
  /** Settings → Connected AIs: the server's link, the connected AI apps and their recent activity. */
  connections: ["connections"] as const,
  /** Home's apps page: what the notification rules hold now and each app's card (GET /api/home/now). */
  homeNow: ["home", "now"] as const,
  /**
   * To-do's card on Home's apps page past tomorrow: each list's open to-dos soonest first. Under `homeNow`, so whatever
   * reads Home's lines again (invalidateRecords) reads it again too.
   */
  homeNearest: (slug: string, day: string) => ["home", "now", "nearest", slug, day] as const,
  /** Which table an entry is in (GET /api/records/:id), for a tick from Home whose line doesn't say it. */
  recordWhere: (id: string) => ["records", id, "where"] as const,
};
