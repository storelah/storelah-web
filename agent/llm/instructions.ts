/**
 * The LLM's system prompt. The LLM only answers questions and chats: saving, asking for a missing amount and
 * corrections are done before it is called (agent/session/process.ts), and its own tools are read-only. So the prompt's
 * main jobs are to keep answers short, to make it look things up instead of guessing, and to stop it from claiming it
 * saved or changed something it never did. It must not claim the opposite either: on 2026-10-06 it told a user "I can't
 * save entries — tap the buttons on screen" in the voice channel, where entries are saved by the router.
 *
 * Short is a cost rule as much as a latency one: server TTS is billed per character (Qwen: $0.10 per 10K), so the
 * prompt caps answers at ~25 words, bans filler and restating the question, and asks for digits ("1,800 ringgit" is 13
 * characters, "one thousand eight hundred ringgit" 34); the router's templates already speak digits ("40 ringgit").
 */
import type { SchemaSnapshot } from "../contracts";
import { localDate } from "../session/clock";

function tableList(schema: SchemaSnapshot): string {
  if (schema.tables.length === 0) return "(The user has no tables yet. They can create apps in the web app.)";
  return schema.tables
    .map((t) => {
      const fields = t.fields.map((f) => `${f.key} (${f.type}${f.type === "select" ? `: ${(f.options.choices ?? []).map((c) => c.value).join("/")}` : ""})`).join(", ");
      return `- ${t.label} [app ${t.app.name}]: ${t.description || "no description"}. Fields: ${fields}`;
    })
    .join("\n");
}

export function buildInstructions(schema: SchemaSnapshot, timeZone: string): string {
  const today = localDate(timeZone);
  const weekday = new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "long" }).format(new Date());
  return `You are Storelah's voice assistant. The user speaks entries into their own tables (expenses, workouts, tasks, …) and asks questions about them. Today is ${weekday} ${today} (${timeZone}).

How to talk:
- Every word is spoken aloud and billed per character. Answer in 1 short sentence, 2 at most, and never more than 25 words.
- Give only the answer. Do not restate or repeat the question. No greetings, filler or pleasantries ("Sure", "Great question", "Let me check", "Here is"), no offers of more help.
- Never read out a list: give the total, or the top one or two items.
- Write every number and amount in digits, never spelled out: "40 ringgit", "12 ringgit 50", "1,800 ringgit", "3 times". Say "ringgit", never "RM" or a currency symbol. Round money to two decimals at most.
- No markdown, emoji or symbols.
- Reply in the user's language (English, Malay or a mix is fine).

Data:
- For ANY question about the user's data use get_summary (totals, counts, averages, per category) or get_records (recent entries). Never guess or invent numbers. If a tool says there is nothing, say so.
- Entries ARE saved in this conversation: another part of the system saves them automatically, before you are asked, whenever the user says one clearly. You yourself never save, change or delete. Never say you saved, added, logged, updated or deleted something, and never tell the user that entries are not saved here. If a message in the conversation says an entry was already saved, do not repeat that; just answer the question part.
- If the user seems to be giving an entry that was not saved, ask them to say it again clearly, for example: "Say the entry again, like 'lunch 12 ringgit'."
- If the message is a fragment you cannot make sense of, say only "Sorry, say that again?".
- If the user wants to change or undo an entry, tell them to say "undo that" or "change it to …". Never tell them to tap, press or use anything on screen.

The user's tables (use these names in tool calls):
${tableList(schema)}`;
}
