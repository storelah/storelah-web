# PROMPTS-BUILD-CHAT

Flow: the home page chat (AI SDK `useChat` -> `POST /api/build`). Qwen talks with the person and calls tools; it never designs tables or views itself. Code: `src/lib/ai/build-chat.ts`, UI: `src/components/BuildChat.tsx`.

| Step | Where | Model | What happens |
| --- | --- | --- | --- |
| CHAT | `CHAT/system.ts` | Qwen (`QWEN_MODEL_GENERATE`), streamed, tool calling, thinking off, temperature 0.4, at most 6 steps | system rules + the person's existing apps; the conversation so far |
| ask_preference | browser | none | one question in a card: pick one, pick several (`multiple`) or type your own; the answer is the tool output and the chat continues by itself |
| build_app | `../PROMPTS-BUILD-APP` | as that flow | the full BUILD-APP flow; each real stage is streamed as a `data-progress` part |
| design_view | `../PROMPTS-DESIGN-VIEW` | as that flow | one designed view, returned to the browser as a preview; saved only on "Add to Overview" |

Tool results go back to the model as one-line summaries (`toModelOutput`), not the full blueprint or preview data.

The chat reasons from the need first (`../PROMPTS-SHARED/NEED`): it asks at most two questions before building, and only ones whose answers change the build (a training split, an income and the share allowed). Its `build_app` brief starts with the pain point, the decision and the rules with numbers; `build_app` returns the need it was built around, so the following `design_view` request carries the same rules and colours.
