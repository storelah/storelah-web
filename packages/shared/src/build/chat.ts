/**
 * How the Build chat reads its messages to draw them, the same on the web (src/components/BuildChat.tsx and
 * BuildPrompt.tsx) and in the Expo app (apps/mobile/src/features/build/chat.tsx): when a "Thinking" line fills a gap,
 * which steps a build shows, and when the heading says the app is ready. Pure, over the chat's message type
 * (./tools.ts), so the two apps cannot drift apart.
 */
import type { SharedBuildChatMessage } from "./tools";

/** What design_view is doing while it runs; it streams no steps of its own. */
export const DESIGN_VIEW_STEPS = [
  "Reading the app's tables",
  "Composing the view",
  "Checking every field and number it uses",
];

/**
 * The stages one build_app call has reported so far (its `data-progress` part, matched by the call's id), or its first
 * stage until the first report arrives.
 */
export function buildAppSteps(message: SharedBuildChatMessage, toolCallId: string): string[] {
  const part = message.parts.find((p) => p.type === "data-progress" && p.id === toolCallId);
  const steps = part?.type === "data-progress" ? part.data.steps : [];
  return steps.length ? steps : ["Reading your request"];
}

/**
 * True while the builder is between visible steps: the reply has started but shows nothing yet, or the last tool has
 * finished and the next one has not begun. One "Thinking" line fills the gap.
 */
export function waiting(message: SharedBuildChatMessage): boolean {
  const shown = message.parts.filter(
    (p) => p.type !== "step-start" && p.type !== "data-progress" && !(p.type === "text" && !p.text.trim()),
  );
  const end = shown.at(-1);
  if (!end) return true;
  return (
    end.type.startsWith("tool-") && "state" in end && (end.state === "output-available" || end.state === "output-error")
  );
}

/** Whether the conversation has built an app (a build_app call with its result): the heading then says it is ready. */
export function hasBuilt(messages: readonly SharedBuildChatMessage[]): boolean {
  return messages.some((m) => m.parts.some((p) => p.type === "tool-build_app" && p.state === "output-available"));
}
