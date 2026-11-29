// Home's Ask AI (the Templates board's rounds 49 and 60: claudePill, SHEETS.connect): storelah has no chat of its own,
// so people ask the AI they already use, and pick which. A grey button on the wordmark's row says "Ask AI", with a green
// dot before the words once Claude is connected; it opens a sheet with one row per AI, each a bold name over a short
// note and its own small button: Claude ("Connect in one tap" with Connect, or "● Connected" with Open), ChatGPT and
// other AI apps ("Copy link"). Connected, "Disconnect Claude" follows. Claude is plain text: no mark, no logo.
//
// Nothing here is new connect logic: Connect opens the same add-connector link as Settings → Connected AIs
// (claudeConnectUrl with MCP_URL), Copy link copies the same link, and Disconnect is the Connect sheet's
// (features/app/ConnectSheet.tsx useDisconnectClaude).
import { useEffect, useState, type ReactNode } from "react";
import { Linking, StyleSheet, View } from "react-native";

import { CLAUDE_URL, claudeConnectUrl } from "@storelah/shared/mcp/connected-ais";

import { useClaudeConnected, useDisconnectClaude } from "@/features/app/ConnectSheet";
import { COPIED_MS, MCP_URL } from "@/features/profile/ConnectedAis";
import { DrawerShell } from "@/features/setup/Drawer";
import { copyText } from "@/lib/clipboard";
import { useSession } from "@/lib/auth/session";
import { PressableScale } from "@/ui/Pressable";
import { SheetClose } from "@/ui/SheetClose";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, OK_DOT, useShelfInk } from "@/ui/tokens";

export const ASK_AI = "Ask AI";
export const ASK_AI_SUB = "Pick the AI you want to ask.";
/** Claude is a name: it keeps its capital on every platform. */
export const DISCONNECT_CLAUDE = "Disconnect Claude";
/** The button (`.htop .hclaude`): 44 high, 16 in, radius 12; the dot 8 across, 8 before the words. */
export const ASK_AI_BUTTON = { height: 44, pad: 16, radius: 12, dot: 8 };

/** The button on Home's wordmark row. `connected`: Claude is, and a green dot says so. */
export function AskAiButton({ connected, onPress }: { connected: boolean; onPress: () => void }) {
  const ink = useShelfInk();
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={connected ? `${ASK_AI}, Claude connected` : ASK_AI}
      style={[styles.button, { backgroundColor: ink.surface }]}
      testID="home-ask-ai"
    >
      {connected ? <View style={styles.dot} testID="home-ask-ai-dot" /> : null}
      <Text style={[styles.buttonWords, { color: ink.ink }]} numberOfLines={1}>
        {ASK_AI}
      </Text>
    </PressableScale>
  );
}

/** One AI: its name over its note, and its button at the right. */
function AiRow({
  name,
  note,
  action,
  label,
  onPress,
  last,
  testID,
}: {
  name: string;
  note: ReactNode;
  action: string;
  label: string;
  onPress: () => void;
  last?: boolean;
  testID: string;
}) {
  const ink = useShelfInk();
  return (
    <View style={[styles.row, last ? null : { borderBottomWidth: 1, borderBottomColor: ink.line }]} testID={testID}>
      <View style={styles.words}>
        <Text variant="headline" style={{ color: ink.ink }} numberOfLines={1}>
          {name}
        </Text>
        <Text variant="meta" style={{ color: ink.ink3 }} numberOfLines={2}>
          {note}
        </Text>
      </View>
      <PressableScale
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={[styles.go, { backgroundColor: ink.surface }]}
        testID={`${testID}-go`}
      >
        <Text style={styles.goWords} numberOfLines={1}>
          {action}
        </Text>
      </PressableScale>
    </View>
  );
}

/** The sheet: one row per AI. */
export function AskAiSheet({ onClose }: { onClose: () => void }) {
  const ink = useShelfInk();
  const connected = useClaudeConnected().length > 0;
  const { state: session } = useSession();
  const [error, setError] = useState("");
  const off = useDisconnectClaude(onClose, setError);
  // "Copy link" reads "Copied" for a moment, on the row it was tapped on.
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), COPIED_MS);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = (row: string) => () => setCopied(copyText(MCP_URL) ? row : null);
  const open = (url: string) => () => {
    onClose();
    void Linking.openURL(url).catch(() => {});
  };
  return (
    <DrawerShell onClose={onClose} testID="ask-ai-sheet">
      <View style={styles.sheet}>
        <View style={[styles.grab, { backgroundColor: ink.addLine }]} />
        <View style={styles.head}>
          <View style={styles.heading}>
            <Text variant="title2" style={{ color: ink.ink }} numberOfLines={1}>
              {ASK_AI}
            </Text>
            <Text variant="meta" style={{ color: ink.ink3 }}>
              {ASK_AI_SUB}
            </Text>
          </View>
          <SheetClose onPress={onClose} testID="ask-ai-close" />
        </View>
        <View>
          <AiRow
            name="Claude"
            note={
              connected ? (
                <Text variant="meta" style={{ color: ink.ink3 }}>
                  <Text variant="meta" style={{ color: OK_DOT }}>
                    ●
                  </Text>{" "}
                  Connected
                </Text>
              ) : (
                "Connect in one tap"
              )
            }
            action={connected ? "Open" : "Connect"}
            label={connected ? "Open Claude" : "Connect Claude"}
            onPress={connected ? open(CLAUDE_URL) : open(claudeConnectUrl(MCP_URL))}
            testID="ask-ai-claude"
          />
          <AiRow
            name="ChatGPT"
            note="Paste the link in ChatGPT"
            action={copied === "chatgpt" ? "Copied" : "Copy link"}
            label="Copy link for ChatGPT"
            onPress={copy("chatgpt")}
            testID="ask-ai-chatgpt"
          />
          <AiRow
            name="Other AI apps"
            note="Cursor, VS Code and others"
            action={copied === "other" ? "Copied" : "Copy link"}
            label="Copy link for other AI apps"
            onPress={copy("other")}
            last
            testID="ask-ai-other"
          />
        </View>
        {error ? (
          <Text variant="meta" tone="bad" testID="ask-ai-error">
            {error}
          </Text>
        ) : null}
        {connected && session !== "readOnly" ? (
          <PressableScale
            onPress={off}
            feedback="opacity"
            accessibilityRole="button"
            accessibilityLabel={DISCONNECT_CLAUDE}
            style={styles.off}
            testID="ask-ai-disconnect"
          >
            <Text style={[styles.offWords, { color: ink.ink2 }]}>{DISCONNECT_CLAUDE}</Text>
          </PressableScale>
        ) : null}
      </View>
    </DrawerShell>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: ASK_AI_BUTTON.height,
    paddingHorizontal: ASK_AI_BUTTON.pad,
    borderRadius: ASK_AI_BUTTON.radius,
    borderCurve: "continuous",
  },
  dot: {
    width: ASK_AI_BUTTON.dot,
    height: ASK_AI_BUTTON.dot,
    borderRadius: ASK_AI_BUTTON.dot / 2,
    backgroundColor: OK_DOT,
  },
  buttonWords: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 20 },
  // `.sheet-up.ask-ai`: the sheet's frame on the page's white.
  sheet: { paddingTop: 8, paddingHorizontal: 20, gap: 14 },
  grab: { alignSelf: "center", width: 36, height: 5, borderRadius: 3 },
  head: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 },
  heading: { flexShrink: 1, gap: 2 },
  // `.mrow`: the name over its note, the button at the right.
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, paddingVertical: 12 },
  words: { flex: 1, minWidth: 0, gap: 2 },
  // `.ask-ai .ai-go`: 36 high, radius 10, the soft grey, the brand's ink.
  go: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  goWords: { fontFamily: FONTS.semibold, fontSize: 15, lineHeight: 20, color: COLORS.brand },
  // `.btn2`: the quiet second button.
  off: { height: 48, alignItems: "center", justifyContent: "center" },
  offWords: { fontFamily: FONTS.medium, fontSize: 17, lineHeight: 22 },
});
