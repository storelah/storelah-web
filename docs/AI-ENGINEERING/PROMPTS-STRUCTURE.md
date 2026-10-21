# Prompts structure

Every prompt sent to a model lives under `src/prompts/`, one folder per flow, one subfolder per step, in process order. The logic in `src/lib/ai/` imports from these files and holds no prompt text. Each step file opens with a header naming the flow, the step number, the model and what is sent; each folder README is a table of its steps in order and names the LangSmith project and root run for that flow.

```
src/prompts/
├── README.md                      what lives here and how to read it
├── PROMPTS-BUILD-APP/
│   ├── README.md                  steps in order: DESIGN → VALIDATE → REPAIR → APPLY
│   └── DESIGN/
│       ├── system.ts              the design rules + registry schemas
│       └── user.ts                the person's sentence
├── PROMPTS-INGEST-DATA/
│   ├── README.md                  steps in order: TRANSCRIBE → ECHO/PARSE → DECIDE + EXTRACT → CHECK → GATE
│   │                              (how the derived context fits together: docs/AI-ENGINEERING/INGEST-INTELLIGENCE.md)
│   │                              (TRANSCRIBE has no prompt file: grok-stt, src/lib/ai/asr.ts)
│   ├── DECIDE/questions.ts        the Jev questions: route (every table + none), labels, picks
│   ├── DECIDE/cards.ts            each table described from its schema (field kinds, units, choices)
│   ├── DECIDE/fallback.ts         the same questions for Qwen when Jev is absent
│   └── EXTRACT/
│       ├── system.ts              row, number, date and text rules (read from the raw transcript)
│       └── user.ts                the table's fields with their contexts + the transcript
├── PROMPTS-FIELD-CONTEXT/
│   ├── README.md                  steps in order: WRITE → VALIDATE → REPAIR → SAVE
│   └── WRITE/
│       ├── system.ts              the rules for one line: what the value is, its unit or currency
│       └── user.ts                the app, the table, the column and the table's other columns
└── PROMPTS-SHARED/
    ├── README.md
    └── JSON-REPAIR/repair.ts      the JSON-mode instruction and the one repair turn
```

| Flow | LangSmith project | Root run | Code |
| --- | --- | --- | --- |
| Build app | `STORELAH-BUILD-APP` | `build-app` | `src/lib/ai/blueprint.ts` |
| Ingest data | `STORELAH-INGEST-DATA-AND-BIN` | `ingest-capture` | `src/lib/ai/pipeline.ts` |
| Field context | (the caller's: a capture's, or none for a column edited by hand) | none of its own | `src/lib/ai/field-context.ts` |

Rules: one prompt per step, no multi-step reasoning inside the model (thinking is off on every Qwen call); every Qwen reply passes Ajv, with one repair turn from `PROMPTS-SHARED`; Jev receives closed questions and returns option keys with probability distributions, never text. To add a step, add a subfolder with a header comment and a row in the folder README.
