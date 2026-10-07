/**
 * The guard rail of a session opened on a held entry (the record button's drawer, SessionState.focus): pure, so it is
 * tested without a database.
 */
import { ENTRY_FILED, ONLY_THIS_ENTRY } from "../router/templates";
import type { Outcome } from "./process";
import type { SessionState } from "./state";

/**
 * A session opened on a held entry (the record button's drawer) is there to file that entry, nothing else: a question
 * or chat is not handed to the LLM, the open question is asked again instead; a save or clarification that would also
 * answer a question keeps only its own line.
 */
export function keepToEntry(state: Pick<SessionState, "pending" | "pushHistory">, outcome: Outcome): Outcome {
  if (outcome.kind === "stop") return outcome;
  if (outcome.say) return { kind: "stop", say: outcome.say, route: outcome.route };
  const say = redirectLine(state);
  state.pushHistory("agent", say);
  return { kind: "stop", say, route: outcome.route };
}

/** What a focused session says to anything off its entry. */
export function redirectLine(state: Pick<SessionState, "pending">): string {
  return state.pending ? `${ONLY_THIS_ENTRY} ${state.pending.question}` : ENTRY_FILED;
}
