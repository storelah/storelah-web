// A recorded build chat, as POST /api/build streams it (the AI SDK UI message stream over SSE, the shape
// createUIMessageStreamResponse writes), for replaying through the mobile transport. Two replies of one conversation:
//  1. the builder's words, the proposed tables (show_structure) and a question (ask_preference, answered on the device);
//  2. after the answer, the same assistant message goes on, one step per tool as streamText runs them: build_app with
//     its data-progress steps and the new app, then a designed view (design_view), then closing words.
// Together they hold every part the chat draws. Shapes follow packages/shared/src/build/tools.ts.
import type { DesignViewOutput } from "@storelah/shared/build/tools";
import type { TemplateSpec } from "@storelah/shared/templates/spec";

export const ASSISTANT_ID = "msg-builder-1";

export const STRUCTURE = {
  tables: [
    {
      name: "Workouts",
      fields: [
        { name: "Exercise", type: "text" },
        { name: "Weight", type: "number", unit: "kg" },
      ],
    },
  ],
};

export const QUESTION = { question: "How often do you train?", options: ["Twice a week", "Three times a week"] };

export const BUILT = {
  slug: "gym-log",
  name: "Gym log",
  description: "Your workouts",
  tables: [{ label: "Workouts", fields: ["Exercise", "Weight"] }],
  need: {},
};

/** The built app as GET /api/apps/gym-log/spec exports it (the finished-app card draws it). */
export const BUILT_SPEC = {
  app: { name: "Gym log", slug: "gym-log", description: "Your workouts", icon: null, color: null },
  collections: [
    {
      key: "workouts",
      label: "Workouts",
      description: "",
      fields: [
        { key: "exercise", label: "Exercise", type: "text", description: "", options: {} },
        { key: "weight", label: "Weight", type: "number", description: "", options: { unit: "kg" } },
      ],
    },
  ],
  components: [],
} as unknown as TemplateSpec;

export const VIEW: DesignViewOutput = {
  slug: "gym-log",
  appName: "Gym log",
  request: "how much I lifted this week",
  kind: "blocks",
  title: "Weekly volume",
  config: {
    collection: "workouts",
    wide: true,
    queries: [{ name: "lifted", kind: "value", aggregate: "sum", field: "weight" }],
    blocks: [{ type: "stat", label: "Lifted this week", value: { query: "lifted" } }],
  },
  preview: { lifted: { kind: "value", value: 1250 } },
  example: true,
  collection: {
    key: "workouts",
    label: "Workouts",
    fields: [{ key: "weight", label: "Weight", type: "number", options: { unit: "kg" } }],
  },
} as unknown as DesignViewOutput;

type Chunk = { type: string } & Record<string, unknown>;

/** The first reply: words, the tables, a question waiting for its answer. */
export const FIRST_REPLY: Chunk[] = [
  { type: "start", messageId: ASSISTANT_ID },
  { type: "start-step" },
  { type: "text-start", id: "t1" },
  { type: "text-delta", id: "t1", delta: "Here is what I would track " },
  { type: "text-delta", id: "t1", delta: "for your gym days." },
  { type: "text-end", id: "t1" },
  { type: "tool-input-start", toolCallId: "call-structure", toolName: "show_structure" },
  { type: "tool-input-available", toolCallId: "call-structure", toolName: "show_structure", input: STRUCTURE },
  { type: "tool-output-available", toolCallId: "call-structure", output: "shown" },
  { type: "tool-input-start", toolCallId: "call-ask", toolName: "ask_preference" },
  { type: "tool-input-available", toolCallId: "call-ask", toolName: "ask_preference", input: QUESTION },
  { type: "finish-step" },
  { type: "finish" },
];

/** The reply after the answer: the build with its steps, the new app, a designed view, closing words. */
export const SECOND_REPLY: Chunk[] = [
  { type: "start", messageId: ASSISTANT_ID },
  { type: "start-step" },
  { type: "tool-input-start", toolCallId: "call-build", toolName: "build_app" },
  { type: "tool-input-available", toolCallId: "call-build", toolName: "build_app", input: { brief: "Gym log" } },
  {
    type: "data-progress",
    id: "call-build",
    data: { steps: ["Reading your request", "Making the tables"], state: "working" },
  },
  {
    type: "data-progress",
    id: "call-build",
    data: { steps: ["Reading your request", "Making the tables", "Done"], state: "done" },
  },
  { type: "tool-output-available", toolCallId: "call-build", output: BUILT },
  { type: "finish-step" },
  { type: "start-step" },
  { type: "tool-input-start", toolCallId: "call-view", toolName: "design_view" },
  {
    type: "tool-input-available",
    toolCallId: "call-view",
    toolName: "design_view",
    input: { slug: "gym-log", request: VIEW.request },
  },
  { type: "tool-output-available", toolCallId: "call-view", output: VIEW },
  { type: "finish-step" },
  // The closing words are a step of their own, with no tool call: nothing is left to send on by itself.
  { type: "start-step" },
  { type: "text-start", id: "t2" },
  { type: "text-delta", id: "t2", delta: "Your gym log is ready." },
  { type: "text-end", id: "t2" },
  { type: "finish-step" },
  { type: "finish" },
];

/** The chunks as the SSE body the server writes. */
export function sse(chunks: Chunk[]): string {
  return chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n";
}

/**
 * A streamed 200 answer carrying `chunks`, in a few pieces so the reader sees it arrive. Shaped like expo/fetch's
 * FetchResponse (not a DOM Response): its body is a ReadableStream of this runtime, the one the SDK's TextDecoderStream
 * and TransformStream pipe with.
 */
export function streamResponse(chunks: Chunk[]): Response {
  const bytes = new TextEncoder().encode(sse(chunks));
  const third = Math.ceil(bytes.length / 3);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += third) controller.enqueue(bytes.slice(i, i + third));
      controller.close();
    },
  });
  const headers = new Headers({ "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" });
  return { ok: true, status: 200, headers, body } as unknown as Response;
}

/**
 * A 200 answer whose connection drops after `chunks`, as expo/fetch ends it on iOS and Android: the body errors with a
 * plain Error in the platform's words (FetchResponse's didFailWithError), not a TypeError.
 */
export function droppedResponse(chunks: Chunk[], words = "The network connection was lost."): Response {
  const bytes = new TextEncoder().encode(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join(""));
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      if (bytes.length) controller.enqueue(bytes);
    },
    pull(controller) {
      controller.error(new Error(words));
    },
  });
  const headers = new Headers({ "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" });
  return { ok: true, status: 200, headers, body } as unknown as Response;
}
