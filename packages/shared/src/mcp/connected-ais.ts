/**
 * Settings → Connected AIs, the pure parts (the web's src/components/connect/ConnectedAis.tsx and
 * src/lib/mcp/connections.ts use them; a phone screen would too): Claude's add-connector link and each MCP tool in
 * the person's words.
 */

/** Claude's own "add a custom connector" dialog, filled in with Storelah and this server's link. */
export const claudeConnectUrl = (mcpUrl: string) =>
  `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Storelah&connectorUrl=${encodeURIComponent(mcpUrl)}`;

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
};
