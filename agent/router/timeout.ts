/**
 * The RouterCall for a turn whose Jev answer did not arrive in time. Kept apart from call.ts so building it never loads
 * the Jev client (which pulls in the usage logger and its database pool).
 */
import type { ParsedValues, RouterCall, TurnState } from "../contracts";

/** For the caller whose own await budget ran out before the call settled: the same shape as a Jev timeout. */
export function timedOutCall(turn: TurnState, parsed: ParsedValues, ms: number): RouterCall {
  return { turnId: turn.turnId, transcript: turn.transcript, parsed, answers: null, error: "timeout", errorMessage: `No Jev answer within ${ms} ms`, model: null, ms };
}
