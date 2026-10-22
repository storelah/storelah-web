import { listApps } from "@/lib/apps";
import { env } from "@/lib/env";
import { formatDateTime } from "@/lib/format";
import { ACTIVITY_DAYS, listConnections, recentActivity } from "@/lib/mcp/connections";
import { mcpResourceUrl } from "@storelah/shared/mcp/scopes";
import { Chip } from "@/components/ui";
import { ClearActivityButton, CopyLink, DisconnectButton } from "./ConnectedAisClient";

/** Claude's own "add a custom connector" dialog, filled in with Storelah and this server's link. */
export const claudeConnectUrl = (mcpUrl: string) =>
  `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Storelah&connectorUrl=${encodeURIComponent(mcpUrl)}`;

/**
 * Settings → Connected AIs: connect Claude in one tap, the link and two lines of steps for ChatGPT and other apps, the
 * apps connected now (what each may do, when it was connected and last used, Disconnect) and the last 20 things they
 * did. The person's words throughout: "Connect Claude", never the protocol's name.
 */
export async function ConnectedAis({ userId, tenantId, readOnly }: { userId: string; tenantId: string; readOnly: boolean }) {
  const mcpUrl = mcpResourceUrl(env.publicBaseUrl());
  const [connections, activity, apps] = await Promise.all([listConnections(userId, tenantId), recentActivity(userId, tenantId), listApps(tenantId)]);
  const appName = new Map(apps.map((a) => [a.slug, a.name]));
  return (
    <section className="space-y-3" aria-labelledby="connected-ais">
      <h2 id="connected-ais" className="text-xl font-normal tracking-tight text-ink">
        Connected AIs
      </h2>
      <p className="text-sm text-ink-2">Let Claude, ChatGPT and other AI apps read your apps and entries, and add to them if you allow it. You sign in and choose what each may do.</p>

      <div className="surface divide-y divide-line">
        <div className="space-y-3 p-5">
          <p className="text-base text-ink">Claude</p>
          <p className="text-sm text-ink-2">Opens Claude with Storelah filled in. Add it, then sign in here with Google.</p>
          <a href={claudeConnectUrl(mcpUrl)} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center justify-center rounded-[var(--radius-pill)] bg-accent px-5 text-sm font-medium text-accent-ink transition hover:bg-accent-hover">
            Connect Claude
          </a>
        </div>
        <div className="space-y-3 p-5">
          <p className="text-base text-ink">ChatGPT</p>
          <p className="text-sm text-ink-2">
            In ChatGPT, open Plugins, choose + then Add custom server, and paste this link. Needs a ChatGPT Business or Pro plan until Storelah is in ChatGPT&apos;s directory.
          </p>
          <CopyLink url={mcpUrl} />
        </div>
        <div className="space-y-3 p-5">
          <p className="text-base text-ink">Other apps</p>
          <p className="text-sm text-ink-2">Claude Code, Cursor, VS Code and others: add a remote server with this link, then sign in when it asks.</p>
          <CopyLink url={mcpUrl} />
        </div>
      </div>

      <h3 className="pt-2 text-base text-ink">Connected now</h3>
      {connections.length === 0 ? (
        <p className="surface p-5 text-sm text-ink-3">No AI app is connected yet.</p>
      ) : (
        <ul className="surface divide-y divide-line">
          {connections.map((c) => (
            <li key={c.clientId} className="flex flex-wrap items-center gap-3 px-5 py-4">
              <div className="min-w-0 grow basis-48 space-y-1">
                <p className="truncate text-base text-ink">
                  {c.name}
                  {c.host ? <span className="text-ink-3"> · {c.host}</span> : null}
                </p>
                <div className="flex flex-wrap gap-1">
                  {c.allows.map((a) => (
                    <Chip key={a} size="sm">
                      {a}
                    </Chip>
                  ))}
                </div>
                <p className="text-xs text-ink-3">
                  {c.connectedAt ? `Connected ${formatDateTime(c.connectedAt)}` : "Connected"}
                  {" · "}
                  {c.lastUsedAt ? `Last used ${formatDateTime(c.lastUsedAt)}` : "Not used yet"}
                </p>
              </div>
              {readOnly ? null : <DisconnectButton clientId={c.clientId} name={c.name} />}
            </li>
          ))}
        </ul>
      )}

      {activity.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-3 pt-2">
            <h3 className="text-base text-ink">Recent activity</h3>
            {readOnly ? null : <ClearActivityButton />}
          </div>
          <p className="text-xs text-ink-3">What each app did, without what it asked or what it got back. Kept for {ACTIVITY_DAYS} days.</p>
          <ul className="surface divide-y divide-line">
            {activity.map((a) => (
              <li key={a.id} className="flex items-baseline gap-3 px-5 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-ink">
                    {a.what}
                    {a.appSlug ? <span className="text-ink-2"> in {appName.get(a.appSlug) ?? a.appSlug}</span> : null}
                    {a.ok ? null : <span className="text-ink-3"> (didn&apos;t work)</span>}
                  </span>
                  <span className="block truncate text-xs text-ink-3">{a.clientName}</span>
                </span>
                <span className="shrink-0 text-xs tabular-nums text-ink-3">{formatDateTime(a.at, false)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
