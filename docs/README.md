# Project docs — read me first (humans and agents)

This folder is the shared memory of the project. Every agent working here should read `agents/working-notes.md` first, then the folder for the area being touched.

| Folder | What is in it |
| --- | --- |
| `agents/` | Working notes for AI agents: conventions, what is verified, what is not, how to test |
| `architecture/` | Data model (schema as data), component registry, capture pipeline, voice agent (`voice-agent.md`: LiveKit worker, token route, /voice page), tenancy and RLS, the shared package and the Expo app (`mobile.md`), the MCP layer (`mcp.md`: OAuth for AI clients, the `/mcp` tools) |
| `AI-ENGINEERING/` | Prompt structure (where every prompt lives) and future plans (the LangChain/LangGraph decision and what to improve first) |
| `ai/` | The AI providers actually used (Qwen on DashScope, Jev), request shapes, prompting and validation rules |
| `decisions/` | Architecture decision records: what was decided, why, and what it overrides |
| `plans/` | Plans for work not yet shipped: the voice ingest agent, the MCP layer (`mcp-layer.md`) and which AI clients it supports (`mcp-supported-platforms.md`) |
| `research/` | Condensed stack research (2026-09-30), the Malaysian speech test set, the MCP research behind the MCP layer, and the personas behind the featured templates (`template-personas.md`: Gym, Expenses, To-do) |
| `setup/` | Local development and Railway deployment, with every environment variable |
| `design/` | Design system: tokens, primitives, React Bits components, the three frames; `expenses-template/` holds the approved Expenses flow and its working prototype |
| `business/` | The business, not the software: strategy (business model, distribution channels), marketing (positioning, app story, strategy audit) and the influencer referral programme with its letter of engagement. Start at `business/README.md` |

Product in one paragraph: one web app (mobile later) in which a user describes a tracker in a sentence, gets a working mini-app made of tables, fields and components, and then adds entries by voice or text that are routed to the right table and labelled automatically. A mini-app is never generated code; it is rows in a fixed schema plus JSON configs validated against a component registry.
