/**
 * Settings → Connected AIs, the pure parts (the web's src/components/connect/ConnectedAis.tsx and
 * src/lib/mcp/connections.ts and the Expo app's src/features/profile/ConnectedAis.tsx use them): Claude's add-connector link and each MCP tool in
 * the person's words, the screen's copy, and how a connection's dates and an activity row's app read. Also which
 * connections are Claude's, for Connect Claude on the web's app page and the phone's Connect sheet.
 */

import { formatDate } from "../format";
import { dayKey, dayLabel, timeOfDay } from "../logs/days";

/** Claude's own "add a custom connector" dialog, filled in with storelah and this server's link. */
export const claudeConnectUrl = (mcpUrl: string) =>
  `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=storelah&connectorUrl=${encodeURIComponent(mcpUrl)}`;

/** Claude itself, to ask it something once it's connected (Home's Ask AI, "Open"). */
export const CLAUDE_URL = "https://claude.ai/new";

/**
 * Claude's connections among an account's connected AIs: named Claude ("Claude", "Claude Code"), or vouched for by
 * claude.ai. Whether any are left decides Connect Claude's state on the web's app page and the phone's Connect sheet.
 */
export const claudeConnections = <C extends { name: string; host: string | null }>(
  list: readonly C[] | undefined,
): C[] => (list ?? []).filter((c) => /claude/i.test(c.name) || /(^|\.)claude\.ai$/i.test(c.host ?? ""));

/** Each tool in the person's words, for the activity list. */
export const TOOL_WORDS: Record<string, string> = {
  list_apps: "Looked at your apps",
  describe_app: "Read how an app is set up",
  query_entries: "Read entries",
  aggregate_entries: "Added up entries",
  get_entry: "Read an entry",
  get_profile: "Checked which account it is",
  search: "Searched your data",
  fetch: "Opened a search result",
  add_entry: "Added an entry",
  log_entry: "Logged an entry from text",
  update_entry: "Changed an entry",
  delete_entry: "Deleted an entry",
  change_numbers: "Changed your numbers",
};

/** How long a tool call stays in the activity list (mcp_calls; the privacy page says so; change both together). */
export const ACTIVITY_DAYS = 90;

/**
 * What each way to connect says. `claude` is the web's line (the dialog opens in this browser); `claudePhone` the
 * phone's: Claude adds a custom connector on the web or the desktop app only, then the Claude phone app uses it
 * (docs/research/mcp-claude-connectors.md), so the phone says the button opens Claude on the web.
 */
export const CONNECT_COPY = {
  intro:
    "Let Claude, ChatGPT and other AI apps read your apps and entries, and add to them if you allow it. You sign in and choose what each may do.",
  claude: "Opens Claude with storelah filled in. Add it, then sign in here with Google.",
  claudePhone: "Opens Claude on the web. Add it there once and the Claude app on your phone can use it.",
  chatgpt:
    "In ChatGPT, open Plugins, choose + then Add custom server, and paste this link. Needs a ChatGPT Business or Pro plan until storelah is in ChatGPT's directory.",
  otherApps: "Claude Code, Cursor, VS Code and others: add a remote server with this link, then sign in when it asks.",
  none: "No AI app is connected yet.",
  activityNote: `What each app did, without what it asked or what it got back. Kept for ${ACTIVITY_DAYS} days.`,
} as const;

/**
 * When a connection was made or last used, in the app time zone: "Today, 2:24 pm" and "Yesterday, 9:05 am" for the last
 * two days, else the day alone ("23 Oct", with the year when it isn't this one). The web's card shows it as is.
 */
export function connectionMoment(at: Date | string, now = new Date()): string {
  const key = dayKey(at);
  const day = dayLabel(key, now);
  if (day === "Today" || day === "Yesterday") return `${day}, ${timeOfDay(at)}`;
  return formatDate(key, key.slice(0, 4) !== dayKey(now).slice(0, 4));
}

/** "Connected 23 Oct · Last used today, 4:02 pm": a connected app's two dates as one line (the phone's), in connectionMoment's words. */
export function connectionWhen(
  c: { connectedAt: Date | string | null; lastUsedAt: Date | string | null },
  now = new Date(),
): string {
  // Mid-line, "Today" and "Yesterday" read in lower case.
  const when = (at: Date | string) => connectionMoment(at, now).replace(/^(Today|Yesterday)/, (w) => w.toLowerCase());
  const connected = c.connectedAt ? `Connected ${when(c.connectedAt)}` : "Connected";
  return `${connected} · ${c.lastUsedAt ? `Last used ${when(c.lastUsedAt)}` : "Not used yet"}`;
}

/** The app an activity row names: its name from `names` (slug → name), else the slug; null for no app. */
export function activityApp(slug: string | null, names: ReadonlyMap<string, string>): string | null {
  return slug ? (names.get(slug) ?? slug) : null;
}
