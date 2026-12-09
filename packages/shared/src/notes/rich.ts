/**
 * A note's text (the Templates board's round 97, `poc.html` noteHtml, notePlain, noteLen, rtMd): kept as small readable
 * text any AI reads plainly, `**bold**`, `*italic*`, `<u>underline</u>`, a "- " line a bullet, "1. " a number. Shown in
 * full (a row's preview, its in-place editor, the Expand page) it is drawn formatted; cut to one line (Notifications,
 * Home's rows, Data) it is plain words (`notePlain`). The 400 limit counts the words, not the marks (`noteLen`).
 *
 * The phone's editor (react-native-enriched-html) speaks HTML: `noteToEnriched` gives it a note and `enrichedToNote`
 * takes its HTML back. A note made of the marks above goes there and back unchanged; anything the note's text has no
 * mark for (a heading, a link, strikethrough, a quote) comes back as its plain words, never dropped.
 */

/** The marks a note's words carry, in the order they open (the board's RT_MARK: bold, italic, underline). */
export const NOTE_MARKS = ["bold", "italic", "underline"] as const;
export type NoteMark = (typeof NOTE_MARKS)[number];

/** A stretch of words and the marks on it. */
export type NoteRun = { text: string } & Record<NoteMark, boolean>;

/**
 * One line of a note: a paragraph, a bullet or a number. `n` is a number's place in its list (1, 2, 3); a run of
 * numbered lines that doesn't count up from 1 stays paragraphs, so its numbers stay its words.
 */
export type NoteBlock = { kind: "p" | "ul" | "ol"; n: number; runs: NoteRun[] };

const BOLD = /\*\*(?=\S)([\s\S]*?\S)\*\*(?!\*)/g;
const ITALIC = /(^|[^*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?!\*)/g;
/** A list line: a bullet ("- ", "* ", "• ") or a number ("1. ", "1) "), then its words. */
const LIST_LINE = /^\s*(?:([-*•])|(\d+)[.)])\s+(.*)$/;

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]!);

/** A line's words with their marks as HTML (`s` already escaped): the board's noteInline. */
export function noteInline(s: string): string {
  return s
    .replace(BOLD, "<strong>$1</strong>")
    .replace(ITALIC, "$1<em>$2</em>")
    .replace(/&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/g, "<u>$1</u>");
}

/** A note as the board draws it in full (`.sv-note`): paragraphs, and bullets and numbers as lists. */
export function noteHtml(md: string | null | undefined): string {
  const out: string[] = [];
  let list = "";
  for (const line of String(md || "").split("\n")) {
    const m = LIST_LINE.exec(line);
    const kind = m ? (m[1] ? "ul" : "ol") : "";
    if (list && list !== kind) {
      out.push(`</${list}>`);
      list = "";
    }
    if (kind && !list) {
      out.push(`<${kind}>`);
      list = kind;
    }
    out.push(kind ? `<li><p>${noteInline(esc(m![3]!))}</p></li>` : `<p>${noteInline(esc(line))}</p>`);
  }
  if (list) out.push(`</${list}>`);
  return out.join("");
}

/**
 * A note's plain words: marks and list markers gone. With `lines`, each line kept (what the limit counts); else one
 * line, its lines joined with " · " (a reminder's, a row's, a search's).
 */
export function notePlain(md: string | null | undefined, lines = false): string {
  const t = String(md || "")
    .replace(/<\/?u>/g, "")
    .replace(BOLD, "$1")
    .replace(ITALIC, "$1$2");
  const ls = t.split("\n").map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim());
  return lines ? ls.join("\n") : ls.filter(Boolean).join(" · ");
}

/** How long a note is against its limit: its words, not its marks (round 97). */
export const noteLen = (md: string | null | undefined): number => notePlain(md, true).length;

// --- From the marks to lines of runs and back ---

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
    }
    return ENTITY[e.toLowerCase()] ?? all;
  });
}

/** The inline tags a note's marks are read from, by name. */
const MARK_TAGS: Record<string, NoteMark> = { b: "bold", strong: "bold", i: "italic", em: "italic", u: "underline" };
/** Tags that end a line. */
const BLOCK_TAGS = new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "codeblock", "pre", "li"]);

const run = (text: string, on: Record<NoteMark, number>): NoteRun => ({
  text,
  bold: on.bold > 0,
  italic: on.italic > 0,
  underline: on.underline > 0,
});

/**
 * HTML (the editor's, or the board's) as lines of runs. Tags a note has no mark for are left out and their words kept;
 * an image or anything else without words gives nothing.
 */
export function htmlBlocks(html: string): NoteBlock[] {
  const blocks: NoteBlock[] = [];
  const lists: ("ul" | "ol")[] = [];
  const on: Record<NoteMark, number> = { bold: 0, italic: 0, underline: 0 };
  /** The block tags open, each with whether a line has come out of it yet (an empty one is an empty line). */
  const open: { said: boolean }[] = [];
  let cur: NoteBlock | null = null;
  const kindNow = (): NoteBlock["kind"] => lists.at(-1) ?? "p";
  const start = () => (cur ??= { kind: kindNow(), n: 0, runs: [] });
  const push = (b: NoteBlock) => {
    blocks.push(b);
    for (const o of open) o.said = true;
  };
  const end = () => {
    if (cur) push(cur);
    cur = null;
  };
  const tokens = html.match(/<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>|[^<]+|</g) ?? [];
  for (const tok of tokens) {
    if (tok.startsWith("<!--")) continue;
    const tag = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)/.exec(tok);
    if (!tag) {
      const text = decode(tok).replace(/\r?\n/g, open.length ? " " : "");
      // Whitespace before a line's first words is the HTML's layout (between blocks, or a list's lines), not words.
      if (!cur && !text.trim()) continue;
      if (text) start().runs.push(run(text, on));
      continue;
    }
    const closing = tag[1] === "/";
    const name = tag[2]!.toLowerCase();
    const mark = MARK_TAGS[name];
    if (mark) {
      on[mark] = Math.max(0, on[mark] + (closing ? -1 : 1));
    } else if (name === "ul" || name === "ol") {
      end();
      if (closing) lists.pop();
      else lists.push(name);
    } else if (name === "br") {
      // A break ends the line it's in; on its own it is an empty line.
      if (cur) end();
      else push({ kind: open.length ? kindNow() : "p", n: 0, runs: [] });
    } else if (BLOCK_TAGS.has(name)) {
      if (closing) {
        // A block that said nothing is an empty line (an empty `<p></p>`, an empty bullet).
        if (!cur && open.length && !open.at(-1)!.said) start();
        end();
        open.pop();
      } else {
        end();
        open.push({ said: false });
      }
    }
  }
  end();
  // Numbers count up within each list.
  let n = 0;
  for (const b of blocks) b.n = b.kind === "ol" ? ++n : (n = 0);
  return blocks;
}

/** A note's lines as runs: each line's marks read as the board reads them (`noteInline`). */
export function noteBlocks(md: string | null | undefined): NoteBlock[] {
  const lines = String(md || "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  const parsed = lines.map((line) => {
    const m = LIST_LINE.exec(line);
    return { line, m, kind: (m ? (m[1] ? "ul" : "ol") : "p") as NoteBlock["kind"] };
  });
  // A run of numbered lines is a list only when it counts 1, 2, 3; else its numbers are its words.
  for (let i = 0; i < parsed.length; i++) {
    if (parsed[i]!.kind !== "ol" || (i > 0 && parsed[i - 1]!.kind === "ol")) continue;
    let j = i;
    while (j < parsed.length && parsed[j]!.kind === "ol") j++;
    const counts = parsed.slice(i, j).every((p, k) => Number(p.m![2]) === k + 1);
    if (!counts) for (let k = i; k < j; k++) parsed[k]!.kind = "p";
  }
  let n = 0;
  return parsed.map(({ line, m, kind }) => {
    const words = kind === "p" ? line : m![3]!;
    const runs = htmlBlocks(`<p>${noteInline(esc(words))}</p>`).flatMap((b) => b.runs);
    return { kind, n: kind === "ol" ? ++n : (n = 0), runs };
  });
}

const OPEN: Record<NoteMark, [string, string]> = {
  bold: ["**", "**"],
  italic: ["*", "*"],
  underline: ["<u>", "</u>"],
};

/** Runs back to a line's text: the board's rtInline, marks opening and closing around the words, spaces outside them. */
export function runsMd(runs: readonly NoteRun[]): string {
  const open: NoteMark[] = [];
  let out = "";
  let pend = "";
  const close = (k: number) => {
    while (open.length > k) out += OPEN[open.pop()!][1];
  };
  for (const r of runs) {
    const t = r.text;
    const core = t.trim();
    if (!core) {
      pend += t;
      continue;
    }
    const want = NOTE_MARKS.filter((k) => r[k]);
    let k = 0;
    while (k < open.length && want.includes(open[k]!)) k++;
    close(k);
    const at = t.indexOf(core);
    out += pend + t.slice(0, at);
    for (const w of want)
      if (!open.includes(w)) {
        out += OPEN[w][0];
        open.push(w);
      }
    out += core;
    pend = t.slice(at + core.length);
  }
  close(0);
  return out + pend;
}

/** Lines of runs back to a note's text (the board's rtMd): a bullet "- ", a number its place, no space at the end. */
export function blocksMd(blocks: readonly NoteBlock[]): string {
  return blocks
    .map((b) => `${b.kind === "ul" ? "- " : b.kind === "ol" ? `${b.n}. ` : ""}${runsMd(b.runs)}`)
    .join("\n")
    .replace(/\s+$/, "");
}

const TAG: Record<NoteMark, string> = { bold: "b", italic: "i", underline: "u" };
const escText = (s: string) => s.replace(/[&<>]/g, (c) => ESC[c]!);

/** A line's runs as the editor's tags (`<b>`, `<i>`, `<u>`), nested in the marks' order. */
function runsHtml(runs: readonly NoteRun[]): string {
  const open: NoteMark[] = [];
  let out = "";
  const close = (k: number) => {
    while (open.length > k) out += `</${TAG[open.pop()!]}>`;
  };
  for (const r of runs) {
    const want = NOTE_MARKS.filter((k) => r[k]);
    let k = 0;
    while (k < open.length && want.includes(open[k]!)) k++;
    close(k);
    for (const w of want)
      if (!open.includes(w)) {
        out += `<${TAG[w]}>`;
        open.push(w);
      }
    out += escText(r.text);
  }
  close(0);
  return out;
}

/**
 * A note as react-native-enriched-html's input reads it (`<html>`, `<p>`, `<b>`, `<i>`, `<u>`, `<ul>`/`<ol>` of `<li>`,
 * an empty line `<br>`), the form its editor gives back.
 */
export function noteToEnriched(md: string | null | undefined): string {
  const out: string[] = [];
  let list: "ul" | "ol" | "" = "";
  for (const b of noteBlocks(md)) {
    const kind = b.kind === "p" ? "" : b.kind;
    if (list && list !== kind) {
      out.push(`</${list}>`);
      list = "";
    }
    if (kind && !list) {
      out.push(`<${kind}>`);
      list = kind;
    }
    const words = runsHtml(b.runs);
    out.push(kind ? `<li>${words}</li>` : words ? `<p>${words}</p>` : "<br>");
  }
  if (list) out.push(`</${list}>`);
  return `<html>\n${out.join("\n")}\n</html>`;
}

/** The editor's HTML back to a note's text. */
export function enrichedToNote(html: string | null | undefined): string {
  return blocksMd(htmlBlocks(String(html || "")));
}

/** A Tiptap document's node, as the board's editor gives it (`ed.getJSON()`). */
export type TiptapNode = {
  type: string;
  text?: string;
  marks?: readonly { type: string }[];
  content?: readonly TiptapNode[];
};

/** A Tiptap line's nodes as runs; a hard break ends the line (the board's rtInline). */
function tiptapLines(nodes: readonly TiptapNode[] | undefined): NoteRun[][] {
  const lines: NoteRun[][] = [[]];
  for (const n of nodes ?? []) {
    if (n.type === "hardBreak") {
      lines.push([]);
      continue;
    }
    const has = (k: NoteMark) => (n.marks ?? []).some((m) => m.type === k);
    lines.at(-1)!.push({ text: n.text ?? "", bold: has("bold"), italic: has("italic"), underline: has("underline") });
  }
  return lines;
}

/** The board's editor's document back to a note's text (`poc.html` rtMd). */
export function rtMd(doc: TiptapNode): string {
  const lines: string[] = [];
  const list = (b: TiptapNode) =>
    (b.content ?? []).forEach((li, i) =>
      (li.content ?? []).forEach((c) =>
        c.type === "paragraph"
          ? lines.push(
              `${b.type === "bulletList" ? "-" : `${i + 1}.`} ${tiptapLines(c.content).map(runsMd).join("\n")}`,
            )
          : list(c),
      ),
    );
  for (const b of doc.content ?? []) {
    if (b.type === "bulletList" || b.type === "orderedList") list(b);
    else lines.push(tiptapLines(b.content).map(runsMd).join("\n"));
  }
  return lines.join("\n").replace(/\s+$/, "");
}
