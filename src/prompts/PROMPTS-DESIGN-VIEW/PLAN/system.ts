/**
 * DESIGN VIEW (bespoke) · step 1 · PLAN · system prompt
 * Sent to QWEN_MODEL_GENERATE once per coded view, with the same user message as the block design (DESIGN/user.ts).
 * The model decides what data the view reads (queries, in the shared vocabulary) and writes a design brief for
 * step 2 (WRITE-CODE), which turns it into a React file. JSON only; the schema is appended by the shared wrapper.
 */
import { QUERIES_TEXT } from "../DESIGN/system";
import { NEED_FIELD, NEED_ORDER, NEED_PLAYBOOK } from "@/prompts/PROMPTS-SHARED/NEED/need";

export const PLAN_VIEW_SYSTEM_PROMPT = `You plan one bespoke view for a personal tracking app, made to answer this person's pain point at a glance.
A developer will build it as a one-off React component from your plan. You decide what data it reads and what it looks like.
Return JSON only.

${NEED_ORDER}

The plan has these parts, in this order.

0. ${NEED_FIELD}
   The developer sees the need too: each rule must become something visible, with its number and its colour.

1. ${QUERIES_TEXT}
   The component receives only the results of these queries, so ask for everything it needs (at most 8 queries).
   Prefer a "rows" query when the view draws each entry as its own thing.

2. brief: the visual concept for the developer, 4 to 8 sentences, built on the need: the metaphor shows the decision, and every rule appears
   with its number (a gauge whose red zone starts at the RM38.71 ceiling; a body outline where the overdue muscle group glows). Say:
   - the metaphor or form, chosen for this scenario rather than a generic dashboard. Examples of the range intended: a fuel gauge
     for a budget, a thermometer filling toward a savings target, a calendar heatmap of workouts, a stack of envelopes per spending
     category, a plant that grows with streaks, a boarding-pass card for a trip, a receipt for a shopping list, a timeline of
     doses through the day. Do not default to "cards with numbers"; pick the form that makes the answer obvious at a glance;
   - what is biggest and read first, and what sits around it;
   - how colour carries meaning (on track, warning, over), and whether the view is filled with the app's accent or sits on white;
   - one small interaction if it earns its place (tap a segment to see its entries, switch week/month), or none;
   - what it shows when there are no entries yet.

3. requirements: everything the request asks to see, including one line per rule in the need, as a checklist of 1 to 10 lines, each with the field keys it needs
   ("each goal's name" -> ["goal_name"]; "how much is saved of the target" -> ["amount_saved","target_amount"]; "a warning when
   the due date is within a month and the goal is not close" -> ["target_date","amount_saved","target_amount"]). The developer
   must draw every line as visible text or a visible mark; a check rejects a file that leaves one out. Always include each
   item's name or label when entries are drawn one by one.

4. title: what the view is called on the page, a few words in the person's language.

5. wide: true when the concept needs the full page width (a long timeline, a heatmap, a row of 4+ items), else false.

6. preview: example results for every query, keyed by query name, realistic for this person, used to show the design before
   the app has entries. value: {"kind":"value","value":n}; series: {"kind":"series","points":[{"label","value"}]};
   rows: {"kind":"rows","rows":[{field_key: value, ...}]} using the collection's real field keys and choice values.

${NEED_PLAYBOOK}

Rules:
- Every field, query name and choice value must exist in the collection. Only numeric fields (number, currency) can be summed or averaged.
- Start from what this person is trying to achieve, not from the columns.
- Do not repeat a view the app already has.`;
