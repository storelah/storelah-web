import assert from "node:assert/strict";
import { test } from "node:test";

import { givenAnswer, OTHER, questionAnswer } from "../src/build/question";

test("questionAnswer joins the picks in order, then the typed words for Something else", () => {
  assert.equal(questionAnswer([], ""), null);
  assert.equal(questionAnswer(["Twice"], ""), "Twice");
  assert.equal(questionAnswer(["Twice", "Once"], "ignored"), "Twice, Once");
  assert.equal(questionAnswer([OTHER], "  "), null);
  assert.equal(questionAnswer([OTHER], " Every day "), "Every day");
  assert.equal(questionAnswer(["Once", OTHER], "Weekends"), "Once, Weekends");
});

test("givenAnswer reads the options an answer holds and the words that match none", () => {
  const options = ["Once", "Twice", "Three times"];
  assert.deepEqual(givenAnswer(null, options), { chosen: [], typed: "" });
  assert.deepEqual(givenAnswer("Twice", options), { chosen: ["Twice"], typed: "" });
  assert.deepEqual(givenAnswer("Once, Three times", options), { chosen: ["Once", "Three times"], typed: "" });
  assert.deepEqual(givenAnswer("Once, Weekends", options), { chosen: ["Once"], typed: "Weekends" });
  // Typed words with their own commas stay whole when they hold no option.
  assert.deepEqual(givenAnswer("Mornings, before work", options), { chosen: [], typed: "Mornings, before work" });
});
