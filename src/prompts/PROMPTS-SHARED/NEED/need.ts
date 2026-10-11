/**
 * SHARED · the person's need, thought through before anything technical.
 *
 * Every flow that designs something for a person (build chat, BUILD-APP blueprint, DESIGN-VIEW blocks) works in the same order: the pain point, the decision they make when they glance at it, their
 * rules and numbers, and only then tables, components and visuals. The JSON replies carry it as a `need` object
 * written FIRST (NeedSchema in src/lib/ai/need.ts): a model writes JSON in order, so it has to state the need
 * before it picks a single column. The playbook gives worked scenarios to reason from, not templates to copy.
 */

/** How to think, as a numbered order. Shared by every designing prompt. */
export const NEED_ORDER = `Think in this order, and finish each step before the next:
1. Pain point: what goes wrong for this person today, in their words (money runs out before month end; legs get skipped; doses get missed).
2. Decision: what they want to know or decide when they glance at the app (can I still spend today? which muscle is overdue? did I take my 2pm dose?).
3. Rules: their numbers and conditions, worked out explicitly (a ceiling, a target, a split, an interval, a share of income), and what turns
   something red or green. Carry the person's own numbers; when they gave none, use a sensible default and say it is a default.
4. Only then the build: tables and choices that can hold those rules, and visuals that answer the decision at a glance.`;

/** Worked scenarios: pain point -> the question worth asking -> rules -> what to build -> what to show. */
export const NEED_PLAYBOOK = `Worked scenarios (reason from them; never copy them blindly):
- Gym. Pain: unsure every muscle group gets trained, and whether they actually show up. Ask: how they split training
  (body parts: chest, back, legs, shoulders, arms, abs / push, pull, legs / upper, lower / full body). Build: a "trained" select whose
  choices are exactly their split plus other, exercise, weight, sets, reps, date. Show: sessions per group this month (the least trained one
  flagged), and a heatmap calendar counting workout days so gaps and streaks are obvious; a weekly target such as 4 sessions if they gave one.
- Spending on a budget. Pain: money runs out before the month ends. Ask: monthly income and the share they allow for spending
  (e.g. 30%). Rule: daily ceiling = income x share / days in month (RM4,000 x 30% / 31 days = RM38.71 a day); a day at or under it is green,
  over it is red; month budget = income x share. Build: amount, category, payment method, date. Show: today's spend against the ceiling
  (red over, green within), what is left of the month's budget, a breakdown by category, and a heatmap of daily spend with the ceiling as
  a threshold.
- Savings goals. Pain: losing sight of which goal is falling behind. Ask: separate goals or one pot, and their target dates.
  Rule: on pace when saved / target >= time elapsed / time available. Show: progress per goal, the ones behind pace flagged.
- Meals. Pain: eating over plan or not planning at all. Ask: their goal (a calorie target such as 1,800, protein, or just planning).
  Rule: daily target. Show: today against the target, the week's plan by day.
- Medication. Pain: missed doses. Ask: which medicines and how many times a day. Rule: a scheduled dose not taken by its time is missed.
  Show: today's doses in time order (taken, due, missed), and a heatmap of days with a missed dose.
- Sleep. Pain: tired mornings. Ask: target hours (7, 8 or 9). Rule: a night under target is short. Show: average against target, short nights flagged.
- To-dos. Pain: things slip past their due date. Ask: how they rank urgency. Show: overdue first and in red, then due this week.
- Reading. Ask: a yearly goal (e.g. 20 books). Rule: on pace when finished >= goal x share of year elapsed. Show: finished against pace, current book.
- Water. Ask: daily target (e.g. 2 litres). Show: today against target as one ring or fill; the week by day.
- Car. Ask: service interval (every 10,000 km or 6 months). Rule: next service = last service + interval. Show: when the next service is due, cost per month.
- Plants. Ask: which plants and how often each needs water. Rule: due when days since last watering >= its interval. Show: which plants are due today.
- A trip budget. Ask: the total budget and the trip dates. Rule: even pace = budget / days of the trip. Show: what is left against
  that pace with a warning before it overshoots, and spending by category (stay, food, transport).
- A small business or stall. Ask: what they sell and their costs. Rule: profit = sales - costs. Show: today's sales and profit, best sellers.`;

/** What the `need` object in a JSON reply holds. */
export const NEED_FIELD = `need (write it FIRST, before anything else): {"pain": the pain point in one sentence, "decision": what they decide or check at a glance,
  "rules": 1 to 6 short lines, each a number or condition worked out explicitly, e.g. "daily ceiling = RM4,000 x 30% / 31 = RM38.71",
  "today at or under the ceiling is green, over is red", "split: push, pull, legs"}. Everything after it must serve this need.`;
