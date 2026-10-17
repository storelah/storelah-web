// Control copy per platform (04-DESIGN-SYSTEM.md "Copy: iOS title case, Android sentence case"). Labels are written
// once in iOS title case ("Delete Account"); `label` shows them in sentence case on Android ("Delete account").
// The primitives apply it to their own control text (Button, ListRow title and value, Menu items, Banner title and
// action, the title and buttons of ui/alerts.ts), and every static header title goes through it too (`headerTitle` for
// a stack screen, the title a sheet or a headerless screen draws itself). Copy drawn outside a primitive (a section
// heading, a hand-built button, link, row or switch row, and the confirmation that takes a button's place) calls it
// itself.
// User content (app and template names, field labels, a schema's own submit label) and server messages never pass
// through it: those primitives take `verbatim`, and a label that mixes copy with a name is cased with the tagged form,
// label`Open ${name}`, which leaves the name exactly as given.
import { Platform } from "react-native";

/** Proper nouns and brand names that keep their capital in sentence case. */
export const KEEP_CAPITALISED: ReadonlySet<string> = new Set([
  "Storelah",
  "Google",
  "Apple",
  "Grok",
  "OpenRouter",
  "Qwen",
  "Alibaba",
  "DashScope",
  "Jev",
  "TypeSafe",
  "LiveKit",
]);

// A word: letters and digits, with apostrophes inside ("Don't"). Hyphens and slashes split words ("Sign-In",
// "Earlier/Later"), so each half is cased on its own. Sentence-ending punctuation followed by a space (or the end)
// starts a new sentence, whose first word keeps its capital.
const TOKEN = /([\p{L}\p{N}][\p{L}\p{N}'’]*)|([.!?:](?=\s|$))/gu;
// Only a plain capitalised word is lowered: acronyms ("AI", "PDF") and mixed case ("iPhone") are names already.
const PLAIN_CAPITALISED = /^\p{Lu}[\p{Ll}\p{N}'’]*$/u;
// The pronoun, alone or contracted ("I", "I'm", "I'll").
const PRONOUN_I = /^I(['’]\p{Ll}+)?$/u;

function keeps(word: string): boolean {
  return KEEP_CAPITALISED.has(word) || PRONOUN_I.test(word) || !PLAIN_CAPITALISED.test(word);
}

/** Lowers the words of `text` after the first of each sentence; `start` says whether `text` opens a sentence. */
function sentenceCase(text: string, start: boolean): { text: string; start: boolean } {
  let atStart = start;
  const out = text.replace(TOKEN, (match: string, word: string | undefined) => {
    if (!word) {
      atStart = true;
      return match;
    }
    const first = atStart;
    atStart = false;
    if (first || keeps(word)) return word;
    return word.charAt(0).toLowerCase() + word.slice(1);
  });
  return { text: out, start: atStart };
}

/**
 * A control label for this platform: unchanged on iOS (and web), sentence case on Android ("Move Earlier/Later" is
 * "Move earlier/later"). As a tag, label`Save to ${app}`, only the written copy is cased: the values (names) are kept
 * exactly as given, and each counts as a word, so a value that opens the label stays its first word.
 */
export function label(text: string): string;
export function label(copy: TemplateStringsArray, ...values: (string | number)[]): string;
export function label(text: string | TemplateStringsArray, ...values: (string | number)[]): string {
  const parts: readonly string[] = typeof text === "string" ? [text] : text;
  if (Platform.OS !== "android") return parts.reduce((all, part, i) => all + String(values[i - 1]) + part);
  let start = true;
  let out = "";
  parts.forEach((part, i) => {
    if (i > 0) {
      const value = String(values[i - 1]);
      out += value;
      if (value.trim()) start = false;
    }
    const cased = sentenceCase(part, start);
    out += cased.text;
    start = cased.start;
  });
  return out;
}
