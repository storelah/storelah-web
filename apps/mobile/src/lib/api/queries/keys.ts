// Every TanStack Query key in the app, so invalidation and cache wipes spell them one way. A key that takes filters
// keeps them last, so `qk.app(slug)` is a prefix of `qk.appData(slug, f)` and invalidating the app refetches its data.
type Filters = readonly string[] | undefined;

export const qk = {
  me: ["me"] as const,
  apps: ["apps"] as const,
  app: (slug: string) => ["apps", slug] as const,
  appData: (slug: string, f?: Filters) => ["apps", slug, "data", f ?? []] as const,
  componentData: (id: string, f?: Filters) => ["components", id, "data", f ?? []] as const,
  captures: (o: { app?: string | null } = {}) => ["captures", o.app ?? null] as const,
  templates: ["templates"] as const,
  conversations: ["conversations"] as const,
};
