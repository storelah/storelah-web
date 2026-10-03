# PROMPTS-DESIGN-VIEW

Two flows. The "Design a view" box on an app lets the person pick "From blocks" (below) or "Bespoke" (further down); the build chat picks for them through the `style` argument of its design_view tool (bespoke for drawings, metaphors and conditional warnings; blocks for plain numbers and lists).

Flow: a request ("how close am I to each goal") becomes a `custom` component config for one app. LangSmith project `storelah-build-app`, run `design-view`. Code: `src/lib/ai/design-view.ts`.

| Step | Folder | Model | What is sent |
| --- | --- | --- | --- |
| 1 DESIGN | `DESIGN/system.ts`, `DESIGN/user.ts` | Qwen (`QWEN_MODEL_GENERATE`), JSON mode, thinking off, temperature 0.5 | the vocabulary and design guidance; the app's collections, fields, choices and existing views, then the request |
| 2 VALIDATE | (code, `lintCustom`) | none | Ajv against `ViewDraftSchema`, then every field, query and placeholder checked against the app |
| 3 REPAIR | `../PROMPTS-SHARED/JSON-REPAIR` | same model | the errors, once |
| 4 PREVIEW | (code) | none | the view's queries run on the real entries; with none yet, the model's example numbers are shown instead |

Nothing is saved by this flow. `saveView` (`src/lib/apps.ts`) saves on "Add to Overview" and checks the config again.

## Bespoke: a coded view

A request becomes a `code` component: queries plus one React file, run in a sandboxed iframe. LangSmith run `design-code-view` (and `repair-code-view`). Code: `src/lib/ai/design-code-view.ts`.

| Step | Folder | Model | What is sent |
| --- | --- | --- | --- |
| 1 PLAN | `PLAN/system.ts`, `DESIGN/user.ts` | Qwen (`QWEN_MODEL_GENERATE`), JSON mode, temperature 0.6 | the query vocabulary and what a design brief must say; the same app context as DESIGN |
| 2 VALIDATE | (code, `lintQueries`) | none | Ajv against the plan schema, then every query against the app's fields; repaired once via `../PROMPTS-SHARED/JSON-REPAIR` |
| 3 WRITE-CODE | `WRITE-CODE/system.ts`, `WRITE-CODE/user.ts` | Qwen coder (`QWEN_MODEL_CODE`), text, temperature 0.5 | the component contract, allowed imports and `@kit`, styling tokens and rules; the fields, queries with example results, the brief |
| 4 CHECK | (code, `compileView`) | none | compile and import allowlist; errors go back with `writeCodeRepairMessage`, 3 attempts in all |
| 5 PREVIEW | (browser) | none | the file draws in its sandbox with real or example results |
| 6 REPAIR | `WRITE-CODE/system.ts` (`writeCodeRepairMessage`) | same coder | the error the file threw in the browser, or the layout problem; once automatically |

Nothing is saved by this flow either. `saveView` compiles and checks the file again on "Add to Overview".

Both paths (DESIGN for blocks, PLAN for bespoke) write `need` first (`../PROMPTS-SHARED/NEED`). Blocks turn each rule into blocks with its numbers (a ceiling becomes a hero whose look alerts red over the limit plus a progress bar against it; what is left is one calc step). The bespoke plan turns each rule into a requirement line, and WRITE-CODE receives the need so every rule shows with its number and colour.
