// The conversation with the builder (web BuildChat.tsx): `useBuildChat` runs the AI SDK's useChat over the build
// transport (./transport.ts), and `BuildChat` draws each message part with a component of ours:
//  - text                 what the builder or the person said
//  - tool-show_structure  the proposed tables, read only; nothing is built yet
//  - tool-ask_preference  a question with options to tap; the answer is the tool's output, sent on by itself
//  - tool-build_app       the build's stages (data-progress parts), then the new app with "Open App"
//  - tool-design_view     the designed view with its example data and "Add to Overview"
// The model picks the tools and fills their inputs on the existing backend; the app owns every pixel.
import { useChat } from "@ai-sdk/react";
import { useQueryClient } from "@tanstack/react-query";
import { lastAssistantMessageIsCompleteWithToolCalls, type ChatAddToolOutputFunction } from "ai";
import { useRouter } from "expo-router";
import { memo, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";

import { buildAppSteps, DESIGN_VIEW_STEPS, hasBuilt, waiting } from "@storelah/shared/build/chat";

import { ViewPreview } from "@/features/design/ViewPreview";
import { qk } from "@/lib/api/queries/keys";
import { LINKS } from "@/lib/links";
import { useBuildModel } from "@/store/build-model";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { Icon } from "@/ui/Icon";
import { EASE_OUT } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, RADII, SPACE } from "@/ui/tokens";

import { chatFailure, createBuildTransport, type BuildChatMessage, type ChatFailure } from "./transport";

export type { BuildChatMessage };
type AddToolOutput = ChatAddToolOutputFunction<BuildChatMessage>;
type Part = BuildChatMessage["parts"][number];

const ENTER = FadeIn.duration(200).easing(EASE_OUT);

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

/** The proposed tables: each table's name and its columns, read only. */
function StructureList({
  tables,
}: {
  tables: { name?: string; fields?: ({ name?: string; type?: string } | undefined)[] }[];
}) {
  return (
    <View style={styles.card} testID="build-part-structure">
      {tables.map((t, i) => (
        <View key={`${t.name}-${i}`} style={styles.table}>
          <Text variant="label">{t.name ?? ""}</Text>
          <Text variant="caption" tone="ink3">
            {(t.fields ?? [])
              .map((f) => f?.name)
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** A question with its options: one to tap, or several and Continue; answered, it stays as a record. */
function Question({
  question,
  options,
  multiple,
  answer,
  open,
  onAnswer,
}: {
  question: string;
  options: string[];
  multiple: boolean;
  answer: string | null;
  open: boolean;
  onAnswer: (text: string) => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const given = answer?.split(", ") ?? [];
  function tap(o: string) {
    if (!open) return;
    if (!multiple) return onAnswer(o);
    setPicked((now) => (now.includes(o) ? now.filter((v) => v !== o) : [...now, o]));
  }
  return (
    <View style={styles.card} testID="build-part-question">
      <Text>{question}</Text>
      <Text variant="caption" tone="ink3">
        {multiple ? "Choose any that apply" : "Choose one"}
      </Text>
      {options.map((o) => {
        const on = open ? picked.includes(o) : given.includes(o);
        return (
          <PressableScale
            key={o}
            onPress={() => tap(o)}
            disabled={!open}
            haptic="selection"
            accessibilityRole={multiple ? "checkbox" : "radio"}
            accessibilityState={{ checked: on, disabled: !open }}
            accessibilityLabel={o}
            style={[styles.option, on ? styles.optionOn : null]}
          >
            <Text variant="label" tone={open || on ? "ink" : "ink3"}>
              {o}
            </Text>
          </PressableScale>
        );
      })}
      {open && multiple ? (
        <Button
          label="Continue"
          disabled={picked.length === 0}
          onPress={() => onAnswer(picked.join(", "))}
          style={styles.continue}
        />
      ) : null}
    </View>
  );
}

/** The finished app: its name, its tables in one line and "Open App", which closes Build onto it. */
function BuiltApp({
  name,
  slug,
  tables,
}: {
  name: string;
  slug: string;
  tables: { label: string; fields: string[] }[];
}) {
  const router = useRouter();
  return (
    <View style={styles.card} testID="build-part-app">
      <Text variant="heading">{name}</Text>
      <Text variant="caption" tone="ink3">
        {tables.map((t) => `${t.label}: ${t.fields.join(", ")}`).join(" · ")}
      </Text>
      <Button label="Open App" haptic="success" onPress={() => router.dismissTo(LINKS.app(slug))} />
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
}: {
  message: BuildChatMessage;
  part: Part;
  addToolOutput: AddToolOutput;
  last: boolean;
  live: boolean;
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
      if (part.state === "output-error" || !part.input?.tables) return null;
      return <StructureList tables={part.input.tables} />;

    case "tool-ask_preference":
      if (part.state === "input-streaming") return live ? <Thinking label="Thinking of a question" /> : null;
      if (!part.input || part.state === "output-error") return null;
      return (
        <Question
          question={part.input.question ?? ""}
          options={part.input.options ?? []}
          multiple={!!part.input.multiple}
          answer={part.state === "output-available" ? part.output : null}
          open={part.state === "input-available" && last}
          onAnswer={(text) => void addToolOutput({ tool: "ask_preference", toolCallId: part.toolCallId, output: text })}
        />
      );

    case "tool-build_app": {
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
          <BuiltApp name={app.name} slug={app.slug} tables={app.tables} />
        </View>
      );
    }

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
      return (
        <View testID="build-part-view">
          <ViewPreview view={part.output} slug={part.output.slug} />
        </View>
      );

    default:
      return null;
  }
}

/** The person's words, in a bubble on the right. */
const UserTurn = memo(function UserTurn({ message }: { message: BuildChatMessage }) {
  const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
  return (
    <View style={styles.userRow}>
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
  const thinking = busy && (!last || last.role === "user" || waiting(last));
  const action =
    onRetry && canRetry(messages, failure)
      ? { label: "Try Again", onPress: onRetry }
      : onReload && failure?.stale
        ? { label: "Reload", onPress: onReload }
        : undefined;
  return (
    <View style={styles.chat} testID="build-chat">
      {messages.map((m) =>
        m.role === "user" ? (
          <UserTurn key={m.id} message={m} />
        ) : (
          <Animated.View key={m.id} entering={ENTER} style={styles.stack}>
            {m.parts.map((p, i) => (
              <AssistantPart
                key={`${m.id}-${i}`}
                message={m}
                part={p}
                addToolOutput={addToolOutput}
                last={m === last}
                live={busy && m === last}
              />
            ))}
          </Animated.View>
        ),
      )}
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
  card: {
    gap: SPACE.sm,
    padding: SPACE.md,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    backgroundColor: COLORS.surface,
  },
  table: { gap: 2 },
  option: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: SPACE.md,
    borderRadius: RADII.md,
    borderCurve: "continuous",
    backgroundColor: COLORS.bg,
  },
  optionOn: { backgroundColor: COLORS.surface2 },
  continue: { alignSelf: "flex-end" },
});
