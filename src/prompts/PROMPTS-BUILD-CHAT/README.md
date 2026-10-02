# PROMPTS-BUILD-CHAT

Flow: the home page chat (AI SDK `useChat` -> `POST /api/build`). Qwen talks with the person and calls tools; it never designs tables or views itself. Code: `src/lib/ai/build-chat.ts`, UI: `src/components/BuildChat.tsx`.

| Step | Where | Model | What happens |
| --- | --- | --- | --- |
| CHAT | `CHAT/system.ts` | Qwen (`QWEN_MODEL_GENERATE`), streamed, tool calling, thinking off, temperature 0.4, at most 6 steps | system rules + the person's existing apps; the conversation so far |
| ask_preference | browser | none | one question in a card: pick one, pick several (`multiple`) or type your own; the answer is the tool output and the chat continues by itself |
| build_app | `../PROMPTS-BUILD-APP` | as that flow | the full BUILD-APP flow; each real stage is streamed as a `data-progress` part |
| design_view | `../PROMPTS-DESIGN-VIEW` | as that flow | one designed view, returned to the browser as a preview; saved only on "Add to Overview" |

Tool results go back to the model as one-line summaries (`toModelOutput`), not the full blueprint or preview data.
