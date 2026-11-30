// Connect Claude (`poc.html` SHEETS.connect, template-foundation.md "Fixed behaviour"): the connection is the account's, not
// this app's. Connect opens `claudeConnectUrl`; its state comes from useConnections; Disconnect uses the existing route, or
// opens Connected AIs when there are several. A read-only connection says so.
import { useRouter } from "expo-router";
import { useState } from "react";
import { Linking, StyleSheet } from "react-native";

import { claudeConnections, claudeConnectUrl } from "@storelah/shared/mcp/connected-ais";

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

/** Whether it may only read: none of what it's allowed says it can change anything. */
const readsOnly = (c: Connection) => !c.allows.some((a) => /add|change|delete|write|log/i.test(a));

/** The account's connections to Claude. `enabled` holds them unread on a page with no Claude button. */
export function useClaudeConnected(enabled = true) {
  const { data } = useConnections({ enabled });
  return claudeConnections(data?.connections);
}

/**
 * Disconnect Claude: the one connection ended through the existing route, or, with several, Connected AIs opened to
 * pick. `onDone` runs once it's ended (or the page is opened), `onError` with the reason when it fails.
 */
export function useDisconnectClaude(onDone: () => void, onError: (reason: string) => void) {
  const router = useRouter();
  const connected = useClaudeConnected();
  const disconnect = useDisconnect();
  const say = useFlowToast((s) => s.say);
  return () => {
    if (connected.length > 1) {
      onDone();
      router.push(LINKS.connectedAis);
      return;
    }
    if (!connected[0]) return;
    disconnect.mutate(connected[0].clientId, {
      onSuccess: () => {
        onDone();
        say("Claude disconnected");
      },
      onError: (e) => onError(failureText(e)),
    });
  };
}

export function ConnectSheet({
  name,
  changes = "your numbers",
  canEdit,
  onClose,
}: {
  name: string;
  /** What Claude may change in it: Expenses' numbers, To-do's to-dos (`poc.html` claude sheet). */
  changes?: string;
  canEdit: boolean;
  onClose: () => void;
}) {
  const connected = useClaudeConnected();
  const [error, setError] = useState("");
  const on = connected.length > 0;
  const words =
    on && connected.every(readsOnly)
      ? `Claude can read your ${name}.`
      : `Claude can read your ${name} and change ${changes} when you ask.`;
  const off = useDisconnectClaude(onClose, setError);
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
