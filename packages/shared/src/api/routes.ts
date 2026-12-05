// Typed paths of the web API (relative; the Expo app prefixes EXPO_PUBLIC_API_URL). Path segments are encoded; query
// strings are built here too, so `?f=` filters and cursors are spelled one way.
const seg = encodeURIComponent;

/** `?k=v&…` from the defined values (arrays repeat the key), or "" when there are none. */
export function query(params: Record<string, string | number | readonly string[] | null | undefined>): string {
  // Built by hand: React Native's URLSearchParams is incomplete.
  const pairs: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v == null || v === "") continue;
    for (const item of typeof v === "string" || typeof v === "number" ? [String(v)] : v)
      pairs.push(`${seg(k)}=${seg(item)}`);
  }
  return pairs.length ? `?${pairs.join("&")}` : "";
}

type Page = { cursor?: string | null };
type Filtered = { f?: readonly string[] };

export const routes = {
  auth: (path: string) => `/api/auth/${path.replace(/^\/+/, "")}`,
  me: () => "/api/me",
  meConsent: () => "/api/me/consent",
  meTour: () => "/api/me/tour",
  meExpensesOffer: () => "/api/me/expenses-offer",
  prereleasePass: () => "/api/prerelease/pass",
  waitlist: () => "/api/waitlist",
  activity: () => "/api/activity",
  apps: () => "/api/apps",
  app: (slug: string) => `/api/apps/${seg(slug)}`,
  appSpec: (slug: string) => `/api/apps/${seg(slug)}/spec`,
  appData: (slug: string, o: Filtered & { surface?: "home" } = {}) =>
    `/api/apps/${seg(slug)}/data${query({ f: o.f, surface: o.surface })}`,
  money: (slug: string) => `/api/apps/${seg(slug)}/money`,
  numbers: (slug: string) => `/api/apps/${seg(slug)}/numbers`,
  componentOrder: (slug: string) => `/api/apps/${seg(slug)}/components/order`,
  views: (slug: string) => `/api/apps/${seg(slug)}/views`,
  build: () => "/api/build",
  capture: () => "/api/capture",
  captureWarm: () => "/api/capture/warm",
  captures: (o: Page & { app?: string | null } = {}) => `/api/captures${query({ cursor: o.cursor, app: o.app })}`,
  notifications: (o: Page = {}) => `/api/notifications${query({ cursor: o.cursor })}`,
  homeNow: () => "/api/home/now",
  capture1: (id: string) => `/api/captures/${seg(id)}`,
  captureEvents: (id: string) => `/api/captures/${seg(id)}/events`,
  captureAudio: (id: string) => `/api/captures/${seg(id)}/audio`,
  records: () => "/api/records",
  recordsRestore: () => "/api/records/restore",
  record: (id: string) => `/api/records/${seg(id)}`,
  // `order: "added"` overrides `sort`; f, period and sort are the web Data page's (RowsQuery).
  collectionRows: (
    id: string,
    o: Page & Filtered & { q?: string | null; order?: "added"; period?: string | null; sort?: string | null } = {},
  ) =>
    `/api/collections/${seg(id)}/rows${query({ cursor: o.cursor, q: o.q, order: o.order, f: o.f, period: o.period, sort: o.sort })}`,
  collectionSummary: (id: string) => `/api/collections/${seg(id)}/summary`,
  recordsDelete: (id: string) => `/api/collections/${seg(id)}/records/delete`,
  fields: (id: string) => `/api/collections/${seg(id)}/fields`,
  field: (id: string, fieldId: string) => `/api/collections/${seg(id)}/fields/${seg(fieldId)}`,
  component: (id: string) => `/api/components/${seg(id)}`,
  componentRows: (id: string, o: Page & Filtered = {}) =>
    `/api/components/${seg(id)}/rows${query({ cursor: o.cursor, f: o.f })}`,
  componentUpcoming: (id: string, o: { after?: string | null } = {}) =>
    `/api/components/${seg(id)}/upcoming${query({ after: o.after })}`,
  componentData: (id: string, o: Filtered & { page?: string | number } = {}) =>
    `/api/components/${seg(id)}/data${query({ f: o.f, page: o.page })}`,
  conversations: () => "/api/conversations",
  conversation: (id: string) => `/api/conversations/${seg(id)}`,
  templates: (o: { detail?: boolean } = {}) => `/api/templates${o.detail ? "?detail=1" : ""}`,
  template: (slug: string) => `/api/templates/${seg(slug)}`,
  templateAdopt: (slug: string) => `/api/templates/${seg(slug)}/adopt`,
  templateSetup: (slug: string) => `/api/templates/${seg(slug)}/setup`,
  templatePublish: (slug: string) => `/api/templates/${seg(slug)}/publish`,
  templateUnpublish: (slug: string) => `/api/templates/${seg(slug)}/unpublish`,
  models: () => "/api/models",
  livekitToken: () => "/api/livekit/token",
  connections: () => "/api/connections",
  connectionDisconnect: () => "/api/connections/disconnect",
  connectionActivity: () => "/api/connections/activity",
} as const;

export type RouteName = keyof typeof routes;
