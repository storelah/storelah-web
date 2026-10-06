/** The LLM prompt keeps the rules that hold spoken (and billed) answers short. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildInstructions } from "../llm/instructions";
import { SCHEMA } from "./fixtures/schema";

const prompt = buildInstructions(SCHEMA, "Asia/Kuala_Lumpur");

test("answers are capped at two short sentences and ~25 words", () => {
  assert.match(prompt, /2 at most/);
  assert.match(prompt, /25 words/);
});

test("no restating the question, no filler, no lists read aloud", () => {
  assert.match(prompt, /Do not restate or repeat the question/);
  assert.match(prompt, /No greetings, filler or pleasantries/);
  assert.match(prompt, /Never read out a list/);
});

test("numbers in digits, ringgit never RM", () => {
  assert.match(prompt, /in digits, never spelled out/);
  assert.match(prompt, /"1,800 ringgit"/);
  assert.match(prompt, /never "RM"/);
});

test("still never claims to have saved anything", () => {
  assert.match(prompt, /Never say you saved, added, logged, updated or deleted something/);
});
