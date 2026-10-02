import { convertToModelMessages, createUIMessageStream, createUIMessageStreamResponse, isStepCount, streamText, toUIMessageStream } from "ai";
import { guardApi } from "@/lib/access";
import { listApps } from "@/lib/apps";
import { buildChatTools, type BuildChatMessage } from "@/lib/ai/build-chat";
import { generateModel } from "@/lib/ai/qwen";
import { currentTenantId } from "@/lib/db/tenant";
import { buildChatSystemPrompt } from "@/prompts/PROMPTS-BUILD-CHAT/CHAT/system";

export const maxDuration = 300;

/** POST { messages } -> a UI message stream (AI SDK). The home page chat; see src/lib/ai/build-chat.ts. */
export async function POST(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  const { messages } = (await req.json()) as { messages: BuildChatMessage[] };
  const tenantId = await currentTenantId();
  const apps = await listApps(tenantId);

  const stream = createUIMessageStream<BuildChatMessage>({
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
      writer.merge(toUIMessageStream({ stream: result.stream }));
    },
    onError: (e) => (e instanceof Error ? e.message : "Something went wrong."),
  });
  return createUIMessageStreamResponse({ stream });
}
