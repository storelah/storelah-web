# PROMPTS-BUILD-CHAT

Flow: the home page chat (AI SDK `useChat` -> `POST /api/build`). Qwen talks with the person and calls tools; it never designs tables or views itself. Code: `src/lib/ai/build-chat.ts`, UI: `src/components/BuildChat.tsx`.

| Step | Where | Model | What happens |
| --- | --- | --- | --- |
| CHAT | `CHAT/system.ts` | Qwen (`QWEN_MODEL_GENERATE`), streamed, tool calling, thinking off, temperature 0.4, at most `MAX_CHAT_STEPS` steps of at most `MAX_CHAT_OUTPUT_TOKENS` each (`src/lib/ai/prompt-limits.ts`) | system rules + the base template (its tables, columns and cards) + the person's existing apps; the recent turns of the conversation (`modelWindow` in `src/lib/ai/build-history.ts`: at most `MAX_CONTEXT_TURNS` turns and about `MAX_CONTEXT_CHARS` characters; when earlier ones are left out, the system prompt says so and restates the tables shown last) |
| show_structure | browser | none | the proposed tables and columns (`src/lib/ai/structure.ts`, limits in the schema), drawn as a plain read-only table; kept as what the person agreed to |
| ask_preference | browser | none | one question in a card: pick one, pick several (`multiple`) or type your own; the answer is the tool output and the chat continues by itself |
| build_app | `../PROMPTS-BUILD-APP` | as that flow | the full BUILD-APP flow, starting from the base template's blueprint and the agreed tables (`designFromBaseUserPrompt`); each real stage is streamed as a `data-progress` part; the app takes the template's palette and counts as an adoption |
| design_view | `../PROMPTS-DESIGN-VIEW` | as that flow | one designed view, returned to the browser as a preview; saved only on "Add to Overview" |

Tool results go back to the model as one-line summaries (`toModelOutput`), not the full blueprint or preview data.

The chat reasons from the need first (`../PROMPTS-SHARED/NEED`): it asks only questions whose answers change the build (a training split, an income and the share allowed). Its `build_app` brief starts with the pain point, the decision and the rules with numbers; `build_app` returns the need it was built around, so the following `design_view` request carries the same rules and colours.

Templates come first (`/build`): every new conversation starts from a template. The request carries `template` (its slug); `POST /api/build` refuses a new conversation without one, saves it with the conversation (`conversations.template_slug`) on the first reply, and from then on uses the saved one, so a reopened `/build?c=<id>` continues from the same base. With a base, the chat treats the template's tables as the starting structure: its first reply shows its proposal (`show_structure`) and asks the single most important question about how the person does things; each answer that changes the tables is shown again; it asks one focused question per turn (usually one to three, still reasoned from the need) and, once it has enough, builds. It never says the app is built before `build_app` returns, and designs a view only when asked. The blueprint must still pass `lintBlueprint` and the product limits (4 tables, 10 fields per table). Conversations from before templates came first have no base and keep the old prompt (`freeChatPrompt`). Sending a template with no words never reaches this flow: the browser adopts it as it is.
