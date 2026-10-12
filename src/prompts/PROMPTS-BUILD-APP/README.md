# PROMPTS-BUILD-APP

Flow: one sentence from the user becomes a validated blueprint (tables, fields, components), then rows. LangSmith project `STORELAH-BUILD-APP`, root run `build-app`. Code: `src/lib/ai/blueprint.ts`.

| Step | Folder | Model | What is sent |
| --- | --- | --- | --- |
| 1 DESIGN | `DESIGN/system.ts`, `DESIGN/user.ts` | Qwen (`QWEN_MODEL_GENERATE`), JSON mode, thinking off, temperature 0.3 | system rules + registry schemas; user sentence, or from the build chat with a base template (`designFromBaseUserPrompt`): the brief, the tables the person agreed to and the template's blueprint to adapt |
| 2 VALIDATE | (code, `lintBlueprint`) | none | Ajv against the blueprint schema, then cross-reference lint |
| 3 REPAIR | `../PROMPTS-SHARED/JSON-REPAIR` | same model | the errors, once, asking for the corrected full object |
| 4 APPLY | (code, `applyBlueprint`) | none | inserts into apps / collections / fields / components |

One prompt per step, no multi-step reasoning inside the model.

The reply starts with `need` (pain point, decision, rules; `../PROMPTS-SHARED/NEED`), validated with the blueprint and split off before the rows are written. Choices come from the person's own split or categories, summary cards match the rule's period and only show what they really aggregate, and a heatmap calendar's thresholds sit on the rule's numbers. Each rule gets the card made for it (goal, streak, heatmap, burndown, leaderboard, upcoming, kanban, funnel, filter chips; each type's `guidance` line, from its module in `src/lib/registry/types`, sits before its schema), within a budget of 3 to 6 overview cards. The user message carries today's date for a trip burndown's from / to.
