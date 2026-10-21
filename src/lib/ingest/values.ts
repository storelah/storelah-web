/**
 * The one rule about a capture's values that needs no model: the identical entry accepted again seconds apart (a double
 * tap) is the same entry sent twice (sameEntry; the pipeline's recentResend settles it onto the earlier capture). It
 * changes no value: the rows a capture saves are EXTRACT's, as the model returned them (src/lib/ai/pipeline.ts).
 */

/** Lowercase words with punctuation and hesitations gone: what two copies of the same entry share. */
export function normalizeTranscript(text: string): string {
  return text
    .toLowerCase()
    .replace(/(\d),(\d{3})/g, "$1$2")
    .replace(/[^\p{L}\p{N}.\s]+/gu, " ")
    .replace(/(?<!\d)\.|\.(?!\d)/g, " ")
    .replace(/\b(?:uh+|um+|umm+|erm+|er|hmm+|mm+|ah+|eh+)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Whether two transcripts are the same entry sent again (a double tap on Send, the same text submitted twice): the same
 * words once case, punctuation and hesitations are gone. Nothing looser: a near-identical entry a minute later is as
 * likely a second entry the person meant (another set of the same exercise, another glass of water, another latte
 * sold), so it is saved. Never for an empty transcript.
 */
export function sameEntry(a: string, b: string): boolean {
  const na = normalizeTranscript(a);
  return na !== "" && na === normalizeTranscript(b);
}
