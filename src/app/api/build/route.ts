import { NextResponse } from "next/server";
import { convertToModelMessages, createUIMessageStream, isStepCount, streamText, toUIMessageStream } from "ai";
import { guardApi, requireAccess } from "@/lib/access";
import { listApps } from "@/lib/apps";
import { buildChatTools, lastStructure, type BuildChatMessage } from "@/lib/ai/build-chat";
import { modelWindow, nextHistory, replyGate, replyResponse } from "@/lib/ai/build-history";
import { MAX_CHAT_OUTPUT_TOKENS, MAX_CHAT_STEPS } from "@/lib/ai/prompt-limits";
import { chooseBuildModel } from "@/lib/ai/build-models";
import { rateLimit } from "@/lib/rate-limit";
import { generateModel, withBuildModel } from "@/lib/ai/qwen";
import { getConversation, isConversationId, saveConversation } from "@/lib/conversations";
import { overviewCards } from "@/components/templates/describe";
import { structureLines, structureOfSpec } from "@/lib/ai/structure";
import { templateForBuild, type TemplateDetail } from "@/lib/templates/templates";
import { currentTenantId } from "@/lib/db/tenant";
import { withUsageRequest } from "@/lib/usage/context";
import { recordRequest } from "@/lib/usage/queue";
import { UserFacingError } from "@/lib/user-facing-error";
import { buildChatSystemPrompt, type ChatBase } from "@/prompts/PROMPTS-BUILD-CHAT/CHAT/system";
import { jsonObject } from "@/lib/route-checks";

export const maxDuration = 300;

/** One reply at a time per person (src/lib/ai/build-history.ts); a reply that never ended stops counting after maxDuration. */
const replies = replyGate(maxDuration * 1000);

/** The base template in words, for the system prompt. */
function chatBase(t: TemplateDetail): ChatBase {
  return { name: t.name, description: t.description, tables: structureLines(structureOfSpec(t.spec)), cards: overviewCards(t.spec).cards.map((c) => `${c.title} (${c.kind})`) };
}

/**
 * The text a failed reply or tool shows in the chat. Only an error written for the person (UserFacingError, thrown by
 * the tools in src/lib/ai/build-chat.ts) goes as it is; anything else (a model provider's error, a model output that
 * failed validation with its lint errors and reply, a database error from saving the app) is logged and replaced, so
 * its details never reach the browser.
 */
function chatErrorText(e: unknown): string {
  if (e instanceof UserFacingError) return e.message;
  console.error("[build] reply failed", e);
  return "Something went wrong. Try again.";
}

/**
 * POST { id, message, model?, template } -> a UI message stream (AI SDK). The Build page chat; see src/lib/ai/build-chat.ts.
 * `message` is the newest message only (the person's next one, or the last assistant message with a question card's
 * answer); the history is the saved conversation (src/lib/ai/build-history.ts). Guardrails, in order: 409 while the
 * person's previous reply is still running; 400 for an empty or too
 * long message or conversation; then the turn counts against the Build quota (429 past it or the burst limit). The
 * model sees only the recent turns (modelWindow), writes at most MAX_CHAT_OUTPUT_TOKENS per step and takes at most
 * MAX_CHAT_STEPS steps (src/lib/ai/prompt-limits.ts).
 * `id` names the conversation; the whole conversation is saved when each reply ends, so it can be reopened. A reply
 * runs to its end even when the person closes or refreshes the page mid-reply (replyResponse), so a build that
 * finishes after they left is saved finished.
 * `template` is the slug of the template the conversation starts from: required for a new conversation (templates come
 * first), saved with it on the first reply, and from then on the saved one wins, so a conversation keeps its base.
 * Conversations from before templates came first have none and continue without one.
 * A template that only setup builds (one with `setup` or an engine) is refused with 400 in words, new or saved.
 * `model` is the model picked next to the prompt bar; the whole turn runs on it. It must be one an admin has switched
 * on for the builder, else 400; without one the default applies (rules in src/lib/ai/build-models.ts).
 */
export async function POST(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  // One build-chat reply (build.chat_reply), timed from here until its stream ends, tools included.
  const started = Date.now();
  const body = ((await jsonObject(req)) ?? {}) as { id?: unknown; message?: unknown; messages?: unknown; model?: unknown; template?: unknown };
  const { id, model, template } = body;
  if (!isConversationId(id)) return NextResponse.json({ error: "Start a new conversation." }, { status: 400 });
  const choice = await chooseBuildModel(model);
  if (!choice.ok) return NextResponse.json({ error: choice.error }, { status: 400 });
  const { userId } = await requireAccess();
  // One reply at a time per person: held from here until the reply has ended and been saved (onEnd), or released
  // below when the request is refused before a reply starts.
  const hold = replies.enter(userId);
  if (!hold) return NextResponse.json({ error: replies.message }, { status: 409 });
  let handedOver = false;
  try {
    const tenantId = await currentTenantId();
    const saved = await getConversation(tenantId, userId, id);
    // The history is the saved conversation; only the newest message comes from the request (src/lib/ai/build-history.ts).
    // `messages` (the whole history) is still read for a page loaded before this change, but only its last message is used.
    const newest = body.message ?? (Array.isArray(body.messages) ? body.messages.at(-1) : undefined);
    const next = nextHistory(saved?.messages ?? [], newest);
    if (!next.ok) return NextResponse.json({ error: next.error }, { status: next.status });
    const messages = next.messages;
    const templateSlug = saved ? saved.templateSlug : typeof template === "string" && template ? template : null;
    if (!saved && !templateSlug) return NextResponse.json({ error: "Pick a template to start." }, { status: 400 });
    const [apps, found] = await Promise.all([listApps(tenantId), templateSlug ? templateForBuild(tenantId, templateSlug, req.headers) : null]);
    if (found && !found.ok) return NextResponse.json({ error: found.error }, { status: found.status });
    const base = found?.template ?? null;
    // Counted once the turn is known to be valid: each reply the model writes is one against the Build quota.
    const limited = await rateLimit("build", userId);
    if (limited) return limited;

    // The model sees only the recent turns (the whole conversation is still saved and shown); when older ones are left
    // out, the tables agreed so far are restated so a build still follows them.
    const shown = modelWindow(messages);
    const agreed = shown.dropped > 0 ? lastStructure(messages) : null;
    const trimmed = shown.dropped > 0 ? { agreed: agreed ? structureLines(agreed) : null } : null;

    // The stream (and the tools it runs later) is created inside the override, so all of it sees the picked model,
    // and inside the usage request, so every call of the turn (chat steps, blueprint, designed views) is logged to this user.
    const stream = withUsageRequest({ flow: "build_chat", step: "chat", userId, tenantId }, () => withBuildModel(choice.model, () => createUIMessageStream<BuildChatMessage>({
      // After the person answers a question the reply continues the same assistant message; passing the
      // history lets the stream reuse that message's id instead of starting a second copy of it.
      originalMessages: messages,
      execute: async ({ writer }) => {
        const tools = buildChatTools(tenantId, writer, { base, messages });
        const result = streamText({
          model: generateModel(),
          instructions: buildChatSystemPrompt(
            apps.map((a) => ({ name: a.name, slug: a.slug })),
            base ? chatBase(base) : null,
            trimmed,
          ),
          messages: await convertToModelMessages(shown.messages, { tools }),
          tools,
          temperature: 0.4,
          maxOutputTokens: MAX_CHAT_OUTPUT_TOKENS,
          // show -> ask, or show -> build -> closing words (a design only when asked), with room for a retry.
          stopWhen: isStepCount(MAX_CHAT_STEPS),
        });
        // Tool errors reach the browser with their own message (they are written for the person), not a generic one.
        writer.merge(toUIMessageStream({ stream: result.stream, onError: chatErrorText }));
      },
      onError: chatErrorText,
      // Saved even when a tool failed, so the conversation reopens as the person saw it; saved when the reply has
      // really ended, also after the person left (replyResponse), so a finished build reopens with its app.
      onEnd: async ({ messages: all, outcome }) => {
        try {
          // An aborted or cancelled reply is not a latency; a failed one is an error.
          if (outcome.status === "completed" || outcome.status === "failed") {
            recordRequest("build.chat_reply", Date.now() - started, { error: outcome.status === "failed", context: { requestId: id, userId, tenantId, flow: "build_chat" } });
          }
          if (!isConversationId(id)) return;
          await saveConversation(tenantId, userId, id, all as BuildChatMessage[], templateSlug).catch((e) => console.error("saving conversation", e));
        } finally {
          replies.leave(userId, hold);
        }
      },
    })));
    handedOver = true;
    return replyResponse(stream);
  } finally {
    if (!handedOver) replies.leave(userId, hold);
  }
}
