# Prompts

Everything sent to a model lives here, grouped by flow and step, so the process can be read top to bottom. The logic in `src/lib/ai/` imports from these files and contains no prompt text.

- `PROMPTS-BUILD-APP/` sentence to app
- `PROMPTS-INGEST-DATA/` audio or text to a saved row
- `PROMPTS-BUILD-CHAT/` the home page conversation that calls the build and design flows as tools
- `PROMPTS-DESIGN-VIEW/` request to a custom view for one app
- `PROMPTS-FIELD-CONTEXT/` one column's context (what its value is) when it has none, for the capture's EXTRACT step
- `PROMPTS-SHARED/` the JSON-mode instruction and the repair turn both flows use

Each folder's README lists its steps in order, the model each step uses and what is sent.
