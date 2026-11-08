import { listApps } from "@/lib/apps";
import { env } from "@/lib/env";
import { formatDate, formatDateTime } from "@/lib/format";
import { listConnections, recentActivity, type Connection } from "@/lib/mcp/connections";
import { addDays, APP_TZ, localDate } from "@storelah/shared/clock";
import { mcpResourceUrl } from "@storelah/shared/mcp/scopes";
import { ButtonLink } from "@/components/ui";
import { claudeConnectUrl, CONNECT_COPY } from "@storelah/shared/mcp/connected-ais";
import { ClearActivityButton, CopyLink, DisconnectButton } from "./ConnectedAisClient";

/**
 * Settings → Connected AIs: connect Claude in one tap, the link and two lines of steps for ChatGPT and other apps, the
 * apps connected now (a card each: what it can do, when it was connected and last used, Disconnect) and the last 20
 * things they did. The person's words throughout: "Connect Claude", never the protocol's name.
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
      <p className="text-sm text-ink-2">{CONNECT_COPY.intro}</p>

      <div className="surface divide-y divide-line">
        <div className="space-y-3 p-5">
          <p className="text-base text-ink">Claude</p>
          <p className="text-sm text-ink-2">{CONNECT_COPY.claude}</p>
          <ButtonLink href={claudeConnectUrl(mcpUrl)} target="_blank" rel="noopener noreferrer" prefetch={false}>
            Connect Claude
          </ButtonLink>
        </div>
        <div className="space-y-3 p-5">
          <p className="text-base text-ink">ChatGPT</p>
          <p className="text-sm text-ink-2">{CONNECT_COPY.chatgpt}</p>
          <CopyLink url={mcpUrl} />
        </div>
        <div className="space-y-3 p-5">
          <p className="text-base text-ink">Other apps</p>
          <p className="text-sm text-ink-2">{CONNECT_COPY.otherApps}</p>
          <CopyLink url={mcpUrl} />
        </div>
      </div>

      <h3 className="pt-2 text-base text-ink">Connected now</h3>
      {connections.length === 0 ? (
        <p className="surface p-5 text-sm text-ink-3">{CONNECT_COPY.none}</p>
      ) : (
        <ul className="space-y-3">
          {connections.map((c) => (
            <ConnectionCard key={c.clientId} connection={c} readOnly={readOnly} />
          ))}
        </ul>
      )}

      {activity.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-3 pt-2">
            <h3 className="text-base text-ink">Recent activity</h3>
            {readOnly ? null : <ClearActivityButton />}
          </div>
          <p className="text-xs text-ink-3">{CONNECT_COPY.activityNote}</p>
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

/**
 * One connected app as a card: its name with the host quieter under it and Disconnect beside it, then behind a soft line
 * what it can do (a line per permission) and two dates, "Connected" and "Last used", in the words of whenWords.
 */
function ConnectionCard({ connection: c, readOnly }: { connection: Connection; readOnly: boolean }) {
  const label = "text-xs text-ink-3";
  const value = "mt-1 text-sm text-ink";
  return (
    <li className="surface p-5">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate text-lg leading-snug font-medium text-ink">{c.name}</p>
          {c.host ? <p className="truncate text-sm text-ink-3">{c.host}</p> : null}
        </div>
        {readOnly ? null : <DisconnectButton clientId={c.clientId} name={c.name} />}
      </div>
      {/* From sm the two dates keep fixed columns, so they line up from card to card. */}
      <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-surface-2 pt-5 sm:grid-cols-[minmax(0,1fr)_9rem_9rem]">
        {c.allows.length > 0 && (
          <div className="col-span-2 sm:col-span-1">
            <dt className={label}>Can</dt>
            {c.allows.map((a) => (
              <dd key={a} className={value}>
                {a}
              </dd>
            ))}
          </div>
        )}
        {c.connectedAt ? (
          <div className="sm:col-start-2">
            <dt className={label}>Connected</dt>
            <dd className={value}>{whenWords(c.connectedAt)}</dd>
          </div>
        ) : null}
        <div className="sm:col-start-3">
          <dt className={label}>Last used</dt>
          <dd className={value}>{c.lastUsedAt ? whenWords(c.lastUsedAt) : "Not used yet"}</dd>
        </div>
      </dl>
    </li>
  );
}

/**
 * A moment as the connection card says it, in the app time zone: "Today, 2:24 pm" and "Yesterday, 9:05 am" for the last
 * two days, else the day alone ("23 Oct", with the year when it isn't this one).
 */
function whenWords(at: Date | string, now = new Date()): string {
  const d = new Date(at);
  const day = localDate(APP_TZ, d);
  const today = localDate(APP_TZ, now);
  const time = formatDateTime(d).split(", ").at(-1);
  if (day === today) return `Today, ${time}`;
  if (day === addDays(today, -1)) return `Yesterday, ${time}`;
  return formatDate(day, day.slice(0, 4) !== today.slice(0, 4));
}
