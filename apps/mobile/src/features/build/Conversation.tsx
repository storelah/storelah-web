// Build with its conversation (web BuildPrompt.tsx once words are sent). Before the first message Build is the pick
// grid and prompt (BuildScreen); sending the first words starts a conversation with the builder from the picked
// template, under a new id that Build's route then names (`/build?c=<id>`), as the web's URL does. A conversation
// named by the route and not the one on screen (a chat opened from Chats, `storelah://build?c=`) is reopened from
// GET /api/conversations/:id; one that is gone says so and offers a new start, and one the server says has changed
// (a 409) is read from it again. While chatting the prompt stays on the keyboard with the template as a chip, and the
// send button stops a running reply.
import { useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { Stack, useNavigation, useRoute } from "expo-router";
import type { NavigationProp, RouteProp } from "expo-router/react-navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { KeyboardChatScrollView, KeyboardController, KeyboardStickyView } from "react-native-keyboard-controller";
import type Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { hasBuilt } from "@storelah/shared/build/chat";

import { ApiFailure } from "@/lib/api/client";
import { useConversation, type Conversation as SavedConversation } from "@/lib/api/queries/conversations";
import { qk } from "@/lib/api/queries/keys";
import { useTemplate } from "@/lib/api/queries/templates";
import { HeaderButton, headerTitle } from "@/features/shell/headers";
import { useBuildPick, type TemplateChoice } from "@/store/build-pick";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { haptic } from "@/ui/haptics";
import { Text } from "@/ui/Text";
import { COLORS, SPACE } from "@/ui/tokens";

import { BuildScreen } from "./BuildScreen";
import { BuildChat, useBuildChat, type BuildChatMessage } from "./chat";
import { Prompt } from "./Prompt";

/** Build's own route and the params it opens with. */
type BuildParams = { index: { template?: string; c?: string } };

/** A conversation started on this screen: its id, the template it starts from and the words that start it. */
type Started = { id: string; template: TemplateChoice; first: string };

/** How near the end (pt) the reader counts as following the reply as it grows. */
const FOLLOW_PX = 120;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** A saved conversation's messages as the chat reads them; anything not shaped like a message is left out. */
export function savedMessages(saved: Pick<SavedConversation, "messages">): BuildChatMessage[] {
  return saved.messages.filter(
    (m): m is BuildChatMessage & typeof m =>
      isObject(m) &&
      typeof m.id === "string" &&
      (m.role === "user" || m.role === "assistant") &&
      Array.isArray(m.parts),
  );
}

/** Build's route params, set in place (replaced, so a dropped param does not linger as `?c=undefined`). */
function useBuildParams() {
  const navigation = useNavigation<NavigationProp<BuildParams, "index">>();
  const route = useRoute<RouteProp<BuildParams, "index">>();
  return useCallback(
    (c: string | null) => {
      const { c: _c, template: _t, ...rest } = route.params ?? {};
      navigation.replaceParams(c ? { ...rest, c } : rest);
    },
    [navigation, route.params],
  );
}

export function BuildFlow({ template, conversation }: { template?: string; conversation?: string }) {
  const qc = useQueryClient();
  const setChatParam = useBuildParams();
  const [started, setStarted] = useState<Started | null>(null);
  // The route names a conversation other than the one on screen: it is read from the server.
  const reopening = conversation && conversation !== started?.id ? conversation : null;
  const saved = useConversation(reopening);

  const start = useCallback(
    (text: string) => {
      const picked = useBuildPick.getState().picked;
      if (!picked) return;
      const id = Crypto.randomUUID();
      setStarted({ id, template: picked, first: text });
      setChatParam(id);
    },
    [setChatParam],
  );
  const fresh = useCallback(() => {
    setStarted(null);
    setChatParam(null);
  }, [setChatParam]);
  // The server's copy moved on without this screen (a 409 for a changed conversation): the chat is read again from the
  // server, as a reopened one is, and goes on from that copy. One started here is named by the route from its first
  // message, so it stops being "started" and is read like any other.
  const reload = useCallback(
    (id: string) => {
      setStarted(null);
      setChatParam(id);
      void qc.resetQueries({ queryKey: qk.conversation(id), exact: true });
    },
    [qc, setChatParam],
  );

  if (reopening) {
    if (saved.data) {
      return (
        <Conversation
          key={saved.data.id}
          id={saved.data.id}
          initial={savedMessages(saved.data)}
          templateSlug={saved.data.templateSlug}
          onNew={fresh}
          onReload={reload}
        />
      );
    }
    if (saved.error) {
      const gone = saved.error instanceof ApiFailure && saved.error.status === 404;
      return (
        <View style={styles.center} testID="build-reopen-error">
          <BuildHeader />
          <Banner
            tone={gone ? "info" : "bad"}
            title={gone ? "This conversation is no longer here" : "The conversation did not load"}
            message={gone ? "Pick a template to start a new one." : "Check your connection, then try again."}
            action={gone ? undefined : { label: "Try Again", onPress: () => void saved.refetch() }}
          />
          <Button label="Start a New Chat" variant="secondary" onPress={fresh} />
        </View>
      );
    }
    return (
      <View style={styles.center} testID="build-reopening" accessible accessibilityLabel="Opening the conversation">
        <BuildHeader />
        <ActivityIndicator color={COLORS.ink3} />
      </View>
    );
  }
  if (started) {
    return (
      <Conversation
        key={started.id}
        id={started.id}
        template={started.template}
        first={started.first}
        onNew={fresh}
        onReload={reload}
      />
    );
  }
  return (
    <>
      <BuildHeader />
      <BuildScreen template={template} onSend={start} />
    </>
  );
}

/** Build's own header (app/build/_layout.tsx), put back after a conversation changed it. */
function BuildHeader() {
  return <Stack.Screen options={{ title: "Build", headerLargeTitleEnabled: true, headerRight: undefined }} />;
}

/** The template chip of a reopened conversation: its name and icon once read. */
function useTemplateChoice(given: TemplateChoice | undefined, slug: string | null | undefined): TemplateChoice | null {
  const one = useTemplate(given ? "" : (slug ?? ""));
  if (given) return given;
  const t = one.data?.template;
  return t ? { slug: t.slug, name: t.name, icon: t.icon } : null;
}

function Conversation({
  id,
  initial,
  template,
  templateSlug,
  first,
  onNew,
  onReload,
}: {
  id: string;
  initial?: BuildChatMessage[];
  template?: TemplateChoice;
  templateSlug?: string | null;
  first?: string;
  onNew: () => void;
  onReload: (id: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const choice = useTemplateChoice(template, templateSlug);
  const slug = template?.slug ?? templateSlug ?? undefined;
  const { messages, sendMessage, addToolOutput, stop, busy, holding, failure } = useBuildChat({
    id,
    initial,
    template: slug,
  });
  const [composer, setComposer] = useState(0);
  const scroller = useRef<Animated.ScrollView>(null);
  const follow = useRef(true);

  // The words that started the conversation go once, as it opens.
  const sent = useRef(false);
  useEffect(() => {
    if (!first || sent.current) return;
    sent.current = true;
    void sendMessage({ text: first });
  }, [first, sendMessage]);

  const send = useCallback(
    (text: string) => {
      follow.current = true;
      void sendMessage({ text });
    },
    [sendMessage],
  );
  // Try Again sends the conversation as it stands once more: the person's last message, or the answered question whose
  // automatic send was turned away (sendMessage with no message; regenerate would drop the answered question).
  const retry = useCallback(() => {
    follow.current = true;
    void sendMessage();
  }, [sendMessage]);
  const reload = useCallback(() => onReload(id), [onReload, id]);
  const startOver = useCallback(() => {
    if (busy) void stop();
    haptic.light();
    onNew();
  }, [busy, stop, onNew]);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    follow.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - FOLLOW_PX;
  }, []);
  // Follow the reply as it grows, unless the person has scrolled up to read.
  const onGrow = useCallback(() => {
    if (follow.current) scroller.current?.scrollToEnd({ animated: false });
  }, []);

  const built = hasBuilt(messages);
  // The app landing while the keyboard is up (the person had just replied): the keyboard goes, so the finished app's
  // card and its Open App show above the composer instead of sitting out of sight under the header. Not on a reopened
  // conversation, which was built before it opened. Through the keyboard controller, which moves the composer and the
  // chat with it (RN's Keyboard.dismiss here left the composer standing where the keyboard had been).
  const builtBefore = useRef(built);
  useEffect(() => {
    if (built && !builtBefore.current) void KeyboardController.dismiss();
    builtBefore.current = built;
  }, [built]);
  return (
    <View style={styles.root} testID="build-conversation">
      <Stack.Screen
        options={{
          title: headerTitle(built ? "Your App Is Ready" : "Creating Your App"),
          headerLargeTitleEnabled: false,
          headerRight: () => <HeaderButton icon="edit" label="New Chat" onPress={startOver} />,
        }}
      />
      <KeyboardChatScrollView
        ref={scroller}
        keyboardLiftBehavior="whenAtEnd"
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        onScroll={onScroll}
        scrollEventThrottle={32}
        onContentSizeChange={onGrow}
        contentContainerStyle={[styles.content, { paddingBottom: composer + SPACE.lg }]}
      >
        <BuildChat
          messages={messages}
          addToolOutput={addToolOutput}
          busy={busy}
          failure={failure}
          onRetry={holding ? undefined : retry}
          onReload={reload}
        />
        {holding ? (
          <Text variant="caption" tone="ink3" style={styles.hold}>
            You can send again in a moment.
          </Text>
        ) : null}
      </KeyboardChatScrollView>
      <KeyboardStickyView
        offset={{ closed: 0, opened: insets.bottom }}
        style={[styles.composer, { paddingBottom: insets.bottom + SPACE.sm }]}
        onLayout={(e) => setComposer(e.nativeEvent.layout.height)}
      >
        <Prompt
          picked={choice}
          onSend={holding ? undefined : send}
          busy={busy}
          onStop={stop}
          placeholder="Reply to the builder"
        />
      </KeyboardStickyView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  content: { paddingHorizontal: SPACE.md },
  center: { flex: 1, justifyContent: "center", gap: SPACE.md, padding: SPACE.md, backgroundColor: COLORS.bg },
  hold: { textAlign: "center" },
  composer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: SPACE.sm,
    paddingHorizontal: SPACE.sm + 4,
    backgroundColor: COLORS.bg,
  },
});
