# Future plans: orchestration and what to improve first

Decision taken 2026-10-02: keep the AI SDK (the open-source `ai` npm library, Apache-2.0) as the code layer for model calls. Do not move to LangChain or LangGraph for the two current flows. Revisit under the conditions below.

Two things share the Vercel name and must not be confused:

| | What it is | Status in this project |
| --- | --- | --- |
| Vercel AI Gateway | a hosted routing and billing service (keys start with `vck_`) | Not used. Jev is called directly at `api.typesafe.ai` with TypeSafe credentials; Qwen is called directly at Model Studio. The gateway remains an optional route in `env.jev()` only. |
| AI SDK (`ai`, `@ai-sdk/*`) | an npm library for calling models from TypeScript; no Vercel account or key involved | Used for every model call: Qwen through `@ai-sdk/openai-compatible`, Jev through `@ai-sdk/typesafe-ai` and `experimental_evaluate`, which is the integration TypeSafe documents. LangSmith's `wrapAISDK` traces it. |

The question in this file is only about the library layer: whether to rewrite those calls on LangChain or LangGraph.

## Why not now

| Concern | What a switch would change | Verdict |
| --- | --- | --- |
| Alignment (right answer) | Nothing. It comes from the model, the prompt, the schema and Ajv validation. LangChain's `withStructuredOutput` does what `generateValidatedJson` does: ask for JSON, parse, validate, retry. Qwen in the Singapore region has no strict JSON-schema mode for either library. | No gain |
| Latency | A few milliseconds of wrapper overhead per call. The seconds measured were model time, fixed by Jev (3.3 s to 0.9 s), thinking off (83 s to 1.4 s) and overlapping decide with extract. | No gain, possibly slightly worse |
| Tool calling, parsing, utilities | Both flows are fixed pipelines: one call per step, no tool loops, no branching state. The structure already exists in `src/prompts/` (one folder per flow, one subfolder per step), one validator, one traced root run per flow. | Already covered |
| Tracing | LangSmith traces both the same way; it is already wired (`src/lib/ai/tracing.ts`). | Neutral |
| Jev | TypeSafe documents the AI SDK path we use (`experimental_evaluate` with direct TypeSafe credentials). A switch means rewriting it on LangChain's TypeSafe integration. | Cost |
| Team cost | A second mental model next to the AI SDK, a larger abstraction surface, days of rewrite for no measurable change. | Cost |

## When to revisit (any one of these)

- A flow needs an agent loop: a conversation that calls tools repeatedly, branches on state, and pauses for human input. Example: editing an app's config through chat ("add a column for tips", "make the chart weekly") with tool calls against the registry.
- A flow needs durable multi-step state with checkpointing and replay, beyond the single `captures` row we keep today.
- More than one model call must be chosen dynamically at run time (a router that picks a path), rather than the fixed decide → extract sequence.

If one of these arrives, adopt LangGraph for that flow only, keep the prompts in `src/prompts/` as the source of text, keep Ajv as the validator, and keep LangSmith projects per flow. Do not migrate the existing build and ingest flows unless they change shape.

## What improves alignment and latency instead (in order)

1. Golden set: 30 to 50 real captures with the expected table, labels and values, run through `runCapture` in CI on every prompt or model change. Seed it from the `captures` table.
2. Threshold tuning: routing confidence is now calibrated per tenant from capture history (`src/lib/ingest/calibration.ts`) before the one `CAPTURE_AUTOSAVE_THRESHOLD` gate; labels are not calibrated yet.
3. Blueprint quality: the "bayar tng" case was a field without an e-wallet choice. Add a lint rule or a prompt rule that payment-method fields in Malaysian apps include cash, card and e-wallet.
4. Extraction speed: trim the extraction prompt to the fields the transcript can plausibly fill, and stream the reply so the card can render early.
5. Transcription quality: run the 30-utterance Malay set in `docs/research/stt-test-set.md` against Qwen3-ASR and record WER and slot accuracy.

## DSPy (asked 2026-10-03)

DSPy compiles prompts: given a dataset of inputs and a metric, it searches instructions and few-shot examples that score best. It fits this product's problem (does the build understand the need, does the view show each rule) better than LangChain does, which adds no capability here. Not yet, for two reasons: there is no dataset or metric to optimise against, and DSPy is Python while the app is TypeScript (the TypeScript port, Ax, is the option to evaluate when the time comes).

The order that pays off: (1) a golden set of 30 to 50 real requests with the need a good build would state (pain, decision, rules) and what the view must show; (2) a metric over that set, partly code (rules carried into the brief, thresholds on the ceiling, a split stored as choices) and partly a model judge; (3) only then let an optimiser (Ax or DSPy against an exported set) pick the instructions and few-shot examples, with the playbook in `PROMPTS-SHARED/NEED` as the seed.

## Record

| Date | Decision |
| --- | --- |
| 2026-10-02 | Keep the AI SDK library (`ai`) for model calls, with Jev direct at TypeSafe and Qwen direct at Model Studio; LangGraph only for a future agentic flow, per the conditions above. |
| 2026-10-03 | Need-first prompting (pain point, decision, rules, then the build) across the chat, the blueprint and both view designers. DSPy deferred until a golden set and a metric exist; LangChain still not needed. |
