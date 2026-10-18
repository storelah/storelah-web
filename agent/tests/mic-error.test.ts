/**
 * A microphone that will not open is described in plain words (src/lib/audio/mic-error.ts), never with the browser's
 * own DOMException text ("Not supported", "Permission denied"), which the capture dock used to show as it was.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { MIC_UNAVAILABLE, micProblem } from "@/lib/audio/mic-error";

test("mic error: each getUserMedia failure gets a plain sentence, not the browser's message", () => {
  assert.equal(micProblem(new DOMException("Permission denied", "NotAllowedError")), "Microphone access is blocked. Allow it in your browser and try again.");
  assert.equal(micProblem(new DOMException("Requested device not found", "NotFoundError")), "No microphone found.");
  assert.equal(micProblem(new DOMException("Could not start audio source", "NotReadableError")), "The microphone is busy in another app. Close it and try again.");
  assert.equal(micProblem(new DOMException("Not supported", "NotSupportedError")), "This browser can't use the microphone.");
  for (const name of ["NotAllowedError", "NotFoundError", "NotReadableError", "NotSupportedError", "SecurityError", "AbortError"]) {
    const text = micProblem(new DOMException("raw browser text", name));
    assert.ok(text && !text.includes("raw browser text"), name);
  }
});

test("mic error: anything that is not a microphone error is left to the caller", () => {
  assert.equal(micProblem(new TypeError("Cannot read properties of undefined (reading 'getUserMedia')")), null);
  assert.equal(micProblem(new Error("The connection dropped while joining.")), null);
  assert.equal(micProblem("boom"), null);
  assert.equal(micProblem(null), null);
  assert.ok(MIC_UNAVAILABLE.length > 0 && !/exception|error/i.test(MIC_UNAVAILABLE));
});
