import { useEffect, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { Connection, ConnectionActivity } from "@storelah/shared/api/contracts";
import { formatDateTime } from "@storelah/shared/format";
import { activityApp, claudeConnectUrl, CONNECT_COPY, connectionWhen } from "@storelah/shared/mcp/connected-ais";
import { mcpResourceUrl } from "@storelah/shared/mcp/scopes";

import { TourSpot } from "@/features/onboarding/spots";
import { PageHead } from "@/features/shell/headers";
import { useApps } from "@/lib/api/queries/apps";
import { useClearActivity, useConnections, useDisconnect } from "@/lib/api/queries/connections";
import { API_URL, failureText } from "@/lib/api/client";
import { copyText } from "@/lib/clipboard";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { Chip } from "@/ui/Chip";
import { label } from "@/ui/copy";
import { GROUPED_TYPE, ListDivider } from "@/ui/ListRow";
import { Screen } from "@/ui/Screen";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { RADII, SPACE, useInk } from "@/ui/tokens";

/**
 * The link Connect Claude fills in and Copy copies: the MCP endpoint of the server this build talks to
 * (https://www.storelah.com/mcp in a release, the dev server's or EXPO_PUBLIC_API_URL's in development).
 */
export const MCP_URL = mcpResourceUrl(API_URL);

/** How long "Copied" shows before the button reads "Copy" again. */
export const COPIED_MS = 1500;

/**
 * Settings → Connected AIs on the phone (web src/components/connect/ConnectedAis.tsx; copy and helpers in
 * @storelah/shared/mcp/connected-ais): connect Claude, the link for ChatGPT and other apps with Copy, the apps connected
 * now with Disconnect, and their recent activity with Clear. The link is the one of the server this build talks to
 * (MCP_URL), so a local build shows the local server's. Connect Claude opens Claude on the web: the Claude phone app uses a custom
 * connector but cannot add one. A read-only session sees everything and changes nothing.
 * Drawn as the board's (v127 `SCREENS.cais`, `.acp`): the page's own head (the round Back and the large title, as
 * Settings'; the stack draws no bar), grey grouped cards with no edge or shadow, Connect Claude in the brand blue, and
 * "Connected Now" in the sections' 600 20/26.
 */
export function ConnectedAis({ readOnly }: { readOnly: boolean }) {
  const insets = useSafeAreaInsets();
  const { data, error, isPending, refetch } = useConnections();
  const { data: apps } = useApps();
  const names = new Map((apps?.apps ?? []).map((a) => [a.slug, a.name]));

  return (
    // The page starts at the status bar's foot and draws its own head, as Settings' first screen does (app/settings).
    <Screen
      contentInsetAdjustmentBehavior="never"
      style={{ marginTop: insets.top }}
      contentContainerStyle={[styles.content, { paddingBottom: SPACE.md + insets.bottom }]}
      scrollIndicatorInsets={{ bottom: insets.bottom }}
      testID="connected-ais-screen"
    >
      <PageHead title={label("Connected AIs")} testID="connected-ais-head" />
      <Text tone="ink2">{CONNECT_COPY.intro}</Text>
      {isPending ? (
        <View style={styles.section} testID="connected-ais-loading">
          <Skeleton height={140} radius={RADII.lg} />
          <Skeleton height={180} radius={RADII.lg} />
        </View>
      ) : error || !data ? (
        <Banner
          tone="bad"
          title="Couldn't Load Connected AIs"
          message={failureText(error)}
          action={{ label: "Try Again", onPress: () => void refetch() }}
          testID="connected-ais-error"
        />
      ) : (
        <>
          <ConnectWays mcpUrl={MCP_URL} />
          <Connections connections={data.connections} readOnly={readOnly} />
          {data.activity.length > 0 ? <Activity rows={data.activity} names={names} readOnly={readOnly} /> : null}
        </>
      )}
    </Screen>
  );
}

/** Claude in one tap (on the web), then ChatGPT and other apps with the link shown once and Copy. */
function ConnectWays({ mcpUrl }: { mcpUrl: string }) {
  return (
    <>
      {/* The first open's last bubble lights both cards: "Connect Claude or ChatGPT here anytime." */}
      <TourSpot name="connect:claude">
        <Card grouped style={styles.block}>
          <Text variant="body">Claude</Text>
          <Text variant="caption" tone="ink2" style={GROUPED_TYPE.small}>
            {CONNECT_COPY.claudePhone}
          </Text>
          {/* `.btn.ac-btn`: the brand blue with white words, 48 high, 4 more above it. */}
          <Button
            label="Connect Claude"
            variant="brand"
            style={styles.connect}
            accessibilityHint="Opens Claude on the web"
            onPress={() => void Linking.openURL(claudeConnectUrl(mcpUrl)).catch(() => {})}
            testID="connect-claude"
          />
        </Card>
      </TourSpot>
      <TourSpot name="connect:chatgpt">
        <Card grouped style={styles.block}>
          <Text variant="body">ChatGPT</Text>
          <Text variant="caption" tone="ink2" style={GROUPED_TYPE.small}>
            {CONNECT_COPY.chatgpt}
          </Text>
          {/* `.ac-way small + b`: 8 more above Other Apps. */}
          <Text variant="body" style={styles.nextWay}>
            {label("Other Apps")}
          </Text>
          <Text variant="caption" tone="ink2" style={GROUPED_TYPE.small}>
            {CONNECT_COPY.otherApps}
          </Text>
          <CopyLink url={mcpUrl} />
        </Card>
      </TourSpot>
    </>
  );
}

/** The link (selectable, so a long press copies it too) and a Copy button that says "Copied" for a moment. */
export function CopyLink({ url }: { url: string }) {
  const ink = useInk();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <View style={styles.link}>
      <View style={[styles.url, { backgroundColor: ink.surface2 }]}>
        <Text
          variant="mono"
          style={styles.urlWords}
          numberOfLines={1}
          ellipsizeMode="middle"
          selectable
          testID="connect-url"
        >
          {url}
        </Text>
      </View>
      {/* `.btn2.ac-2`: a grey pill on the card, 40 high, no edge. */}
      <Button
        label={copied ? "Copied" : "Copy"}
        variant="soft"
        style={[styles.quiet, { backgroundColor: ink.surface2 }]}
        accessibilityLabel="Copy link"
        haptic="success"
        onPress={() => setCopied(copyText(url))}
        testID="connect-copy"
      />
    </View>
  );
}

function Connections({ connections, readOnly }: { connections: Connection[]; readOnly: boolean }) {
  return (
    <View style={styles.section}>
      <Text variant="heading" style={GROUPED_TYPE.head}>
        {label("Connected Now")}
      </Text>
      {connections.length === 0 ? (
        <Card grouped testID="connections-empty">
          <Text variant="body" tone="ink3">
            {CONNECT_COPY.none}
          </Text>
        </Card>
      ) : (
        <Card grouped padded={false}>
          {connections.map((c, i) => (
            <View key={c.clientId}>
              {i > 0 ? <ListDivider icons={false} grouped /> : null}
              <ConnectionRow connection={c} readOnly={readOnly} />
            </View>
          ))}
        </Card>
      )}
    </View>
  );
}

/** One connected app: name and host, what it may do, its dates, and Disconnect, which asks once in place. */
function ConnectionRow({ connection: c, readOnly }: { connection: Connection; readOnly: boolean }) {
  const ink = useInk();
  const disconnect = useDisconnect();
  const [confirming, setConfirming] = useState(false);
  return (
    <View style={styles.row} testID={`connection-${c.name}`}>
      <Text variant="body" numberOfLines={1}>
        {c.name}
        {c.host ? <Text tone="ink3">{` · ${c.host}`}</Text> : null}
      </Text>
      <View style={styles.chips}>
        {c.allows.map((a) => (
          <Chip key={a}>{a}</Chip>
        ))}
      </View>
      <Text variant="caption">{connectionWhen(c)}</Text>
      {readOnly ? null : confirming || disconnect.isPending ? (
        <View style={styles.actions}>
          {disconnect.isError ? (
            <Text variant="caption" tone="bad" style={styles.grow}>
              {failureText(disconnect.error)}
            </Text>
          ) : (
            <View style={styles.grow} />
          )}
          <Button
            label="Keep"
            variant="ghost"
            disabled={disconnect.isPending}
            onPress={() => {
              disconnect.reset();
              setConfirming(false);
            }}
            testID="disconnect-keep"
          />
          <Button
            label="Disconnect"
            variant="destructive"
            loading={disconnect.isPending}
            accessibilityLabel={label`Disconnect ${c.name}`}
            onPress={() => disconnect.mutate(c.clientId)}
            testID="disconnect-confirm"
          />
        </View>
      ) : (
        <View style={styles.actions}>
          <View style={styles.grow} />
          <Button
            label="Disconnect"
            variant="soft"
            style={[styles.quiet, { backgroundColor: ink.surface2 }]}
            onPress={() => setConfirming(true)}
            testID="disconnect"
          />
        </View>
      )}
    </View>
  );
}

function Activity({
  rows,
  names,
  readOnly,
}: {
  rows: ConnectionActivity[];
  names: ReadonlyMap<string, string>;
  readOnly: boolean;
}) {
  const clear = useClearActivity();
  const [confirming, setConfirming] = useState(false);
  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text variant="heading" style={[GROUPED_TYPE.head, styles.grow]}>
          {label("Recent Activity")}
        </Text>
        {readOnly ? null : confirming || clear.isPending ? (
          <>
            <Button
              label="Keep"
              variant="ghost"
              disabled={clear.isPending}
              onPress={() => {
                clear.reset();
                setConfirming(false);
              }}
              testID="clear-keep"
            />
            <Button
              label="Clear"
              variant="destructive"
              loading={clear.isPending}
              accessibilityLabel={label("Clear Activity")}
              onPress={() => clear.mutate(undefined, { onSuccess: () => setConfirming(false) })}
              testID="clear-confirm"
            />
          </>
        ) : (
          <Button label="Clear Activity" variant="ghost" onPress={() => setConfirming(true)} testID="clear-activity" />
        )}
      </View>
      {clear.isError ? (
        <Text variant="caption" tone="bad">
          {failureText(clear.error)}
        </Text>
      ) : null}
      <Text variant="caption">{CONNECT_COPY.activityNote}</Text>
      <Card grouped padded={false}>
        {rows.map((a, i) => {
          const app = activityApp(a.appSlug, names);
          return (
            <View key={a.id}>
              {i > 0 ? <ListDivider icons={false} grouped /> : null}
              <View style={styles.activity} testID={`activity-${a.id}`}>
                <View style={styles.grow}>
                  <Text variant="label" tone="ink" numberOfLines={1}>
                    {a.what}
                    {app ? <Text tone="ink2">{` in ${app}`}</Text> : null}
                    {a.ok ? null : <Text tone="ink3">{" (didn't work)"}</Text>}
                  </Text>
                  <Text variant="caption" numberOfLines={1}>
                    {a.clientName}
                  </Text>
                </View>
                <Text variant="caption" tabular>
                  {formatDateTime(a.at, false)}
                </Text>
              </View>
            </View>
          );
        })}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  // Its head 4 under the status bar, as Settings' (PageHead's own 4, none of Screen's 16 on top); its blocks 16 apart
  // (board v127 `.acp` gap 16).
  content: { gap: SPACE.md, paddingTop: 0 },
  section: { gap: SPACE.sm },
  block: { gap: SPACE.sm },
  connect: { minHeight: 48, marginTop: SPACE.xs },
  nextWay: { marginTop: SPACE.sm },
  link: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, marginTop: SPACE.xs },
  // `.ac-url`: 10 by 12 in, 12 corners, the link in mono 13/18.
  url: {
    flex: 1,
    justifyContent: "center",
    paddingVertical: 10,
    paddingHorizontal: SPACE.sm + SPACE.xs,
    borderRadius: 12,
    borderCurve: "continuous",
  },
  urlWords: { fontSize: 13, lineHeight: 18 },
  quiet: { minHeight: 40, borderRadius: RADII.pill },
  row: { padding: SPACE.md, gap: SPACE.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.xs },
  actions: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  head: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  activity: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: SPACE.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm + SPACE.xs,
  },
  grow: { flex: 1, minWidth: 0 },
});
