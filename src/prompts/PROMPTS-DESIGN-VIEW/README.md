# PROMPTS-DESIGN-VIEW

Used by the "Add component" box on an app's Overview and by the build chat's design_view tool.

Flow: a request ("how close am I to each goal") becomes a `custom` component config for one app. LangSmith project `storelah-build-app`, run `design-view`. Code: `src/lib/ai/design-view.ts`.

| Step | Folder | Model | What is sent |
| --- | --- | --- | --- |
| 1 DESIGN | `DESIGN/system.ts`, `DESIGN/user.ts` | Qwen (`QWEN_MODEL_GENERATE`), JSON mode, thinking off, temperature 0.5 | the vocabulary and design guidance; the app's collections, fields, choices and existing views, then the request |
| 2 VALIDATE | (code, `lintCustom`) | none | Ajv against `ViewDraftSchema`, then every field, query and placeholder checked against the app |
| 3 REPAIR | `../PROMPTS-SHARED/JSON-REPAIR` | same model | the errors, once |
| 4 PREVIEW | (code) | none | the view's queries run on the real entries; with none yet, the model's example numbers are shown instead |

Nothing is saved by this flow. `saveView` (`src/lib/apps.ts`) saves on "Add to Overview" and checks the config again.

The reply writes `need` first (`../PROMPTS-SHARED/NEED`), and the blocks turn each rule into blocks with its numbers (a ceiling becomes a hero whose look alerts red over the limit plus a progress bar against it; what is left is one calc step).
