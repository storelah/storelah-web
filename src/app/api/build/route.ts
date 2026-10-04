import { convertToModelMessages, createUIMessageStream, createUIMessageStreamResponse, isStepCount, streamText, toUIMessageStream } from "ai";
import { guardApi, requireAccess } from "@/lib/access";
import { listApps } from "@/lib/apps";
import { buildChatTools, type BuildChatMessage } from "@/lib/ai/build-chat";
import { isBuildModel } from "@/lib/ai/models";
import { generateModel, withBuildModel } from "@/lib/ai/qwen";
import { isConversationId, saveConversation } from "@/lib/conversations";
import { currentTenantId } from "@/lib/db/tenant";
import { withUsageRequest } from "@/lib/usage/context";
import { buildChatSystemPrompt } from "@/prompts/PROMPTS-BUILD-CHAT/CHAT/system";

export const maxDuration = 300;

/**
 * POST { id, messages, model? } -> a UI message stream (AI SDK). The home page chat; see src/lib/ai/build-chat.ts.
 * `id` names the conversation; the whole conversation is saved when each reply ends, so it can be reopened.
 * `model` is the Qwen model picked next to the prompt bar (src/lib/ai/models.ts); the whole turn runs on it.
 */
export async function POST(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  const { id, messages, model } = (await req.json()) as { id?: string; messages: BuildChatMessage[]; model?: unknown };
  const { userId } = await requireAccess();
  const tenantId = await currentTenantId();
  const apps = await listApps(tenantId);

  // The stream (and the tools it runs later) is created inside the override, so all of it sees the picked model,
  // and inside the usage request, so every call of the turn (chat steps, blueprint, designed views) is logged to this user.
  const stream = withUsageRequest({ flow: "build_chat", step: "chat", userId, tenantId }, () => withBuildModel(isBuildModel(model) ? model : undefined, () => createUIMessageStream<BuildChatMessage>({
    // After the person answers a question the reply continues the same assistant message; passing the
    // history lets the stream reuse that message's id instead of starting a second copy of it.
    originalMessages: messages,
    execute: async ({ writer }) => {
      const tools = buildChatTools(tenantId, writer);
      const result = streamText({
        model: generateModel(),
        instructions: buildChatSystemPrompt(apps.map((a) => ({ name: a.name, slug: a.slug }))),
        messages: await convertToModelMessages(messages, { tools }),
        tools,
        temperature: 0.4,
        // ask -> build -> design -> closing words, with room for one retry.
        stopWhen: isStepCount(6),
      });
      // Tool errors reach the browser with their own message (they are written for the person), not a generic one.
      writer.merge(toUIMessageStream({ stream: result.stream, onError: (e) => (e instanceof Error ? e.message : "Something went wrong.") }));
    },
    onError: (e) => (e instanceof Error ? e.message : "Something went wrong."),
    // Saved even when a tool failed, so the conversation reopens as the person saw it.
    onEnd: async ({ messages: all }) => {
      if (!isConversationId(id)) return;
      await saveConversation(tenantId, userId, id, all as BuildChatMessage[]).catch((e) => console.error("saving conversation", e));
    },
  })));
  return createUIMessageStreamResponse({ stream });
}
