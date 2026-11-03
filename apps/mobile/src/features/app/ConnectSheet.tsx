// Connect Claude (`poc.html` SHEETS.connect, template-foundation.md "Fixed behaviour"): the connection is the account's, not
// this app's. Connect opens `claudeConnectUrl`; its state comes from useConnections; Disconnect uses the existing route, or
// opens Connected AIs when there are several. A read-only connection says so.
import { useRouter } from "expo-router";
import { useState } from "react";
import { Linking, StyleSheet } from "react-native";

import { claudeConnectUrl } from "@storelah/shared/mcp/connected-ais";

import { MCP_URL } from "@/features/profile/ConnectedAis";
import { useFlowToast } from "@/features/numbers/FlowToast";
import { Drawer } from "@/features/setup/Drawer";
import { Cta, FLOW_TEXT, Hint } from "@/features/setup/parts";
import { failureText } from "@/lib/api/client";
import { useConnections, useDisconnect, type ConnectionsData } from "@/lib/api/queries/connections";
import { LINKS } from "@/lib/links";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { FONTS, SECONDARY_TEXT } from "@/ui/tokens";

type Connection = ConnectionsData["connections"][number];

/** Claude's connections: named Claude, or vouched for by claude.ai. */
export const claudeConnections = (list: readonly Connection[] | undefined): Connection[] =>
  (list ?? []).filter((c) => /claude/i.test(c.name) || /(^|\.)claude\.ai$/i.test(c.host ?? ""));

/** Whether it may only read: none of what it's allowed says it can change anything. */
const readsOnly = (c: Connection) => !c.allows.some((a) => /add|change|delete|write|log/i.test(a));

/** The account's connections to Claude. `enabled` holds them unread on a page with no Claude button. */
export function useClaudeConnected(enabled = true) {
  const { data } = useConnections({ enabled });
  return claudeConnections(data?.connections);
}

export function ConnectSheet({ name, canEdit, onClose }: { name: string; canEdit: boolean; onClose: () => void }) {
  const router = useRouter();
  const connected = useClaudeConnected();
  const disconnect = useDisconnect();
  const say = useFlowToast((s) => s.say);
  const [error, setError] = useState("");
  const on = connected.length > 0;
  const words =
    on && connected.every(readsOnly)
      ? `Claude can read your ${name}.`
      : `Claude can read your ${name} and change your numbers when you ask.`;
  const off = () => {
    if (connected.length > 1) {
      onClose();
      router.push(LINKS.connectedAis);
      return;
    }
    disconnect.mutate(connected[0].clientId, {
      onSuccess: () => {
        onClose();
        say("Claude disconnected");
      },
      onError: (e) => setError(failureText(e)),
    });
  };
  return (
    <Drawer title={on ? "Claude connected" : "Connect Claude"} onClose={onClose} closes={false} testID="connect-sheet">
      <Text style={styles.words} testID="connect-words">
        {words}
      </Text>
      <Hint text={error} bad testID="connect-hint" />
      {on ? (
        <>
          <Cta label="Done" paper onPress={onClose} testID="connect-done" />
          {canEdit ? <Second label="Disconnect" onPress={off} testID="connect-off" /> : null}
        </>
      ) : (
        <>
          <Cta
            label="Connect"
            paper
            onPress={() => {
              onClose();
              void Linking.openURL(claudeConnectUrl(MCP_URL)).catch(() => {});
            }}
            testID="connect-on"
          />
          <Second label="Not now" onPress={onClose} testID="connect-later" />
        </>
      )}
    </Drawer>
  );
}

/** The sheet's quiet second button (`poc.html` `.btn2`). */
function Second({ label, onPress, testID }: { label: string; onPress: () => void; testID: string }) {
  return (
    <PressableScale
      onPress={onPress}
      feedback="opacity"
      accessibilityRole="button"
      accessibilityLabel={label}
      style={styles.second}
      testID={testID}
    >
      <Text style={styles.secondWords}>{label}</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  words: { ...FLOW_TEXT.body, color: SECONDARY_TEXT },
  second: { height: 48, alignItems: "center", justifyContent: "center" },
  secondWords: { fontFamily: FONTS.medium, fontSize: 18, lineHeight: 24, color: SECONDARY_TEXT },
});
