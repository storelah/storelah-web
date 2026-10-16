// The conversation with the builder (web BuildChat.tsx): `useBuildChat` runs the AI SDK's useChat over the build
// transport (./transport.ts), and `BuildChat` draws each message part with a component of ours:
//  - text                 what the builder or the person said
//  - tool-show_structure  the proposed tables, read only; nothing is built yet
//  - tool-ask_preference  a question with options to tap; the answer is the tool's output, sent on by itself
//  - tool-build_app       the build's stages (data-progress parts), then the new app drawn like a template card
//  - tool-design_view     the designed view with its example data, "Add to Overview" and "Open <app>"
// The model picks the tools and fills their inputs on the existing backend; the app owns every pixel. The newest reply
// ends with the line that says AI made it, unless it ends on a card that already says so (shared needsBuildDisclosure).
import { useChat } from "@ai-sdk/react";
import { useQueryClient } from "@tanstack/react-query";
import { lastAssistantMessageIsCompleteWithToolCalls, type ChatAddToolOutputFunction } from "ai";
import { memo, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";

import { buildAppSteps, DESIGN_VIEW_STEPS, hasBuilt, waiting } from "@storelah/shared/build/chat";
import { needsBuildDisclosure } from "@storelah/shared/build/disclosure";

import { qk } from "@/lib/api/queries/keys";
import { useBuildModel } from "@/store/build-model";
import { Banner } from "@/ui/Banner";
import { useOutcomeHaptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { FADE_IN } from "@/ui/motion";
import { Text } from "@/ui/Text";
import { COLORS, SPACE } from "@/ui/tokens";

import { AppReady } from "./parts/AppReady";
import { BuildDisclosure } from "./parts/BuildDisclosure";
import { DesignView } from "./parts/DesignView";
import { QuestionCard } from "./parts/QuestionCard";
import { StructurePreview } from "./parts/StructurePreview";
import { chatFailure, createBuildTransport, type BuildChatMessage, type ChatFailure } from "./transport";

export type { BuildChatMessage };
type AddToolOutput = ChatAddToolOutputFunction<BuildChatMessage>;
type Part = BuildChatMessage["parts"][number];

/**
 * The chat with the builder. `id` names the conversation (a UUID; the server saves it under that id after each
 * reply); `initial` is a reopened conversation's messages; `template` is the slug it starts from. The model is read at
 * each send, so the request sent by itself after an answered question carries the same pick.
 */
export function useBuildChat({
  id,
  initial,
  template,
}: {
  id: string;
  initial?: BuildChatMessage[];
  template?: string;
}) {
  const qc = useQueryClient();
  const { model } = useBuildModel();
  // Made once per chat; the model and template it sends are kept up to date as they change.
  const [link] = useState(() => createBuildTransport({ model, template }));
  useEffect(() => link.setContext({ model, template }), [link, model, template]);
  // A 429 with a short wait holds the send button until it has passed (now ticks each second until then).
  const [holdUntil, setHoldUntil] = useState(0);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (holdUntil <= now) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [holdUntil, now]);
  const chat = useChat<BuildChatMessage>({
    id,
    messages: initial,
    transport: link.transport,
    // A tapped answer completes the question's tool call: the reply goes on by itself.
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    // Each finished reply is saved by the server and spent quota (a failed one too); a built app joins the Apps grid.
    onError: (e) => {
      const hold = chatFailure(e)?.holdFor;
      if (!hold) return;
      const at = Date.now();
      setNow(at);
      setHoldUntil(at + hold * 1000);
    },
    onFinish: ({ message }) => {
      void qc.invalidateQueries({ queryKey: qk.conversations, exact: true });
      void qc.invalidateQueries({ queryKey: qk.models });
      if (hasBuilt([message])) void qc.invalidateQueries({ queryKey: qk.apps });
    },
  });
  const busy = chat.status === "submitted" || chat.status === "streaming";
  const holding = holdUntil > now;
  return { ...chat, busy, holding, failure: chatFailure(chat.error) };
}

/** A working line with the step under way (web Thinking): spinning while `working`, a tick or a stop once not. */
export function Thinking({
  label,
  steps = [],
  working = true,
  failed = false,
}: {
  label: string;
  steps?: string[];
  working?: boolean;
  failed?: boolean;
}) {
  const step = steps.at(-1);
  return (
    <View
      style={styles.thinking}
      accessible
      accessibilityLabel={step ? `${label}. ${step}` : label}
      accessibilityLiveRegion="polite"
      testID="build-thinking"
    >
      {working ? (
        <ActivityIndicator size="small" color={COLORS.ink3} />
      ) : (
        <Icon name={failed ? "error" : "checkCircle"} size={18} tone={failed ? "bad" : "ink3"} />
      )}
      <View style={styles.thinkingText}>
        <Text variant="label" tone="ink2">
          {label}
        </Text>
        {step && working ? (
          <Text variant="caption" tone="ink3" numberOfLines={1}>
            {step}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/**
 * One part of the builder's message. `live`: this message is the one streaming now. A tool step without its result
 * is working only then; in a reopened conversation (or after the stream broke off) it never will finish, so it shows
 * as stopped, not spinning. `last`: only the last message's question can still be answered.
 */
function AssistantPart({
  message,
  part,
  addToolOutput,
  last,
  live,
  drawnBefore,
}: {
  message: BuildChatMessage;
  part: Part;
  addToolOutput: AddToolOutput;
  last: boolean;
  live: boolean;
  drawnBefore: ReadonlySet<string>;
}) {
  switch (part.type) {
    case "text":
      return part.text.trim() ? (
        <Text selectable style={styles.said}>
          {part.text}
        </Text>
      ) : null;

    case "tool-show_structure":
      if (part.state === "input-streaming") return live ? <Thinking label="Drafting the tables" /> : null;
      // A proposal past the limits is refused before it is shown; the builder sends a smaller one.
      if (part.state === "output-error" || !part.input?.tables) return null;
      return <StructurePreview structure={part.input} />;

    case "tool-ask_preference":
      if (part.state === "input-streaming") return live ? <Thinking label="Thinking of a question" /> : null;
      if (!part.input || part.state === "output-error") return null;
      return (
        <QuestionCard
          question={part.input.question ?? ""}
          options={part.input.options ?? []}
          multiple={!!part.input.multiple}
          answer={part.state === "output-available" ? part.output : null}
          open={part.state === "input-available" && last}
          onAnswer={(text) => void addToolOutput({ tool: "ask_preference", toolCallId: part.toolCallId, output: text })}
        />
      );

    case "tool-build_app":
      return <BuildAppPart message={message} part={part} live={live} arriving={!drawnBefore.has(part.toolCallId)} />;

    case "tool-design_view":
      if (part.state === "output-error") {
        return <Thinking label={`Could not design the view: ${part.errorText}`} working={false} failed />;
      }
      if (part.state !== "output-available") {
        return live ? (
          <Thinking label="Designing a view for your situation" steps={DESIGN_VIEW_STEPS} />
        ) : (
          <Thinking label="The view was not finished" working={false} failed />
        );
      }
      return <DesignView view={part.output} />;

    default:
      return null;
  }
}

/**
 * The build's stages, then the new app. Its outcome is felt once, in the frame it lands while the person watches
 * (`arriving`: the step was not on screen when the chat opened); a reopened conversation's finished build stays silent.
 */
function BuildAppPart({
  message,
  part,
  live,
  arriving,
}: {
  message: BuildChatMessage;
  part: Extract<Part, { type: "tool-build_app" }>;
  live: boolean;
  arriving: boolean;
}) {
  useOutcomeHaptic(
    part.state === "output-available" ? "success" : part.state === "output-error" ? "error" : null,
    arriving,
  );
  const steps = buildAppSteps(message, part.toolCallId);
  if (part.state === "output-error") return <Thinking label="Could not build the app" working={false} failed />;
  if (part.state !== "output-available") {
    return live ? (
      <Thinking label="Building your app" steps={steps} />
    ) : (
      <Thinking label="The build stopped before it finished" working={false} failed />
    );
  }
  const app = part.output;
  return (
    <View style={styles.stack}>
      <Thinking label={`Built ${app.name}`} working={false} />
      <AppReady name={app.name} slug={app.slug} tables={app.tables} />
    </View>
  );
}

const toolCallIdOf = (p: Part): string[] => ("toolCallId" in p ? [p.toolCallId] : []);

/** The person's words, in a bubble on the right. */
const UserTurn = memo(function UserTurn({ message }: { message: BuildChatMessage }) {
  const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
  return (
    <View style={styles.userRow} testID="build-user-turn">
      <View style={styles.bubble}>
        <Text selectable style={styles.said}>
          {text}
        </Text>
      </View>
    </View>
  );
});

/**
 * Whether Try Again can send the failed request once more as it was: the person's message is still the last one (no
 * reply to it came), or the builder's question is answered and that answer's automatic send was turned away before any
 * reply (the server still waits for the answer, and the question cannot be answered twice). A reply that broke off part
 * way is not sent again: the server may have finished and saved it.
 */
export function canRetry(messages: BuildChatMessage[], failure: ChatFailure | null | undefined): boolean {
  if (!failure?.retryable) return false;
  if (messages.at(-1)?.role === "user") return true;
  return failure.refused && lastAssistantMessageIsCompleteWithToolCalls({ messages });
}

/**
 * The conversation, top to bottom. `busy` keeps one "Thinking" line after the messages from the send until the
 * builder's first visible part. A failed request shows its message (400, 409, 429 with its wait, a dropped stream).
 * Try Again sends it once more where that can go through (canRetry); a conversation the server says has changed is
 * read again with Reload.
 */
export function BuildChat({
  messages,
  addToolOutput,
  busy,
  failure,
  onRetry,
  onReload,
}: {
  messages: BuildChatMessage[];
  addToolOutput: AddToolOutput;
  busy: boolean;
  failure?: ChatFailure | null;
  onRetry?: () => void;
  onReload?: () => void;
}) {
  const last = messages.at(-1);
  // The disclosure goes once, under the builder's newest reply, once it has finished arriving.
  const newest = messages.reduce<BuildChatMessage | undefined>((n, m) => (m.role === "assistant" ? m : n), undefined);
  const disclosed = newest && !(busy && newest === last) && needsBuildDisclosure(newest) ? newest : undefined;
  // The tool steps already there when the chat opened (a reopened conversation): their outcomes are not news.
  const [drawnBefore] = useState(() => new Set(messages.flatMap((m) => m.parts.flatMap(toolCallIdOf))));
  const thinking = busy && (!last || last.role === "user" || waiting(last));
  const action =
    onRetry && canRetry(messages, failure)
      ? { label: "Try Again", onPress: onRetry }
      : onReload && failure?.stale
        ? { label: "Reload", onPress: onReload }
        : undefined;
  return (
    <View style={styles.chat} testID="build-chat">
      {/* A reopened conversation is already there: only turns that arrive while it is open fade in. */}
      <LayoutAnimationConfig skipEntering>
        {messages.map((m) =>
          m.role === "user" ? (
            <UserTurn key={m.id} message={m} />
          ) : (
            <Animated.View key={m.id} entering={FADE_IN} style={styles.stack}>
              {m.parts.map((p, i) => (
                <AssistantPart
                  key={`${m.id}-${i}`}
                  message={m}
                  part={p}
                  addToolOutput={addToolOutput}
                  last={m === last}
                  live={busy && m === last}
                  drawnBefore={drawnBefore}
                />
              ))}
              {m === disclosed ? <BuildDisclosure /> : null}
            </Animated.View>
          ),
        )}
      </LayoutAnimationConfig>
      {thinking ? <Thinking label="Thinking" /> : null}
      {failure && !busy ? (
        <Banner
          tone="bad"
          title={failure.status === 429 ? "Slow down a moment" : "The builder could not answer"}
          message={failure.message}
          action={action}
          testID="build-chat-error"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chat: { gap: SPACE.lg, paddingVertical: SPACE.md },
  stack: { gap: SPACE.md },
  said: { lineHeight: 24 },
  userRow: { flexDirection: "row", justifyContent: "flex-end" },
  bubble: {
    maxWidth: "82%",
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm + 2,
    borderRadius: 22,
    borderBottomRightRadius: 8,
    borderCurve: "continuous",
    backgroundColor: COLORS.surface,
  },
  thinking: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, minHeight: 24 },
  thinkingText: { flex: 1, minWidth: 0 },
});
