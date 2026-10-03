# PROMPTS-SHARED

Text both flows send. `JSON-REPAIR/repair.ts`: the JSON-mode instruction appended to every Qwen user message, and the single repair turn sent when a reply fails schema validation.

`NEED/need.ts`: how every designing prompt thinks, in order: the person's pain point, the decision they make at a glance, their rules with the numbers worked out, and only then tables, components and visuals. `NEED_ORDER` is that order, `NEED_FIELD` the `need` object each JSON reply writes first (schema in `src/lib/ai/need.ts`; a model writes JSON in order, so the need is spelled out before any column or block), and `NEED_PLAYBOOK` a set of worked scenarios (gym split, a spending ceiling from income, savings pace, doses, sleep, plants...) to reason from. Used by BUILD-CHAT, BUILD-APP and both DESIGN-VIEW paths.
