import assert from "node:assert/strict";
import { test } from "node:test";

import type { CaptureDTO, CaptureResponse, CaptureStep, FieldLike } from "../src/domain/dto";
import {
  APP_COLORS,
  CAPTURE_STAGES,
  CAPTURE_STATUSES,
  FIELD_TYPES,
  TEMPLATE_CATEGORIES,
  TEMPLATE_GOOD_FOR_MAX,
  TEMPLATE_STATUSES,
  USER_ROLES,
} from "../src/domain/enums";
import {
  FIELDS_FULL_MESSAGE,
  MAX_FIELDS_PER_TABLE,
  MAX_ROWS_PER_TABLE,
  MAX_TABLES_PER_APP,
  TABLE_FULL_MESSAGE,
  TABLES_FULL_MESSAGE,
} from "../src/domain/limits";

// The database columns hold these exact strings: a changed tuple changes stored data, so each is pinned here.
test("the enum tuples are the stored values", () => {
  assert.deepEqual(APP_COLORS, ["red", "yellow", "green", "blue", "purple"]);
  assert.deepEqual(FIELD_TYPES, ["text", "number", "currency", "date", "datetime", "boolean", "select", "location"]);
  assert.deepEqual(CAPTURE_STATUSES, ["processing", "saved", "needs_confirmation", "confirmed", "discarded", "failed"]);
  assert.deepEqual(CAPTURE_STAGES, ["transcribing", "understanding", "filing", "routed", "extracting", "saving"]);
  assert.deepEqual(USER_ROLES, ["user", "admin"]);
  assert.deepEqual(TEMPLATE_STATUSES, ["draft", "published"]);
  assert.deepEqual(TEMPLATE_CATEGORIES, ["health", "money", "business", "travel", "habits", "other"]);
  assert.equal(TEMPLATE_GOOD_FOR_MAX, 160);
});

test("the limits and their messages", () => {
  assert.equal(MAX_TABLES_PER_APP, 3);
  assert.equal(MAX_FIELDS_PER_TABLE, 10);
  assert.equal(MAX_ROWS_PER_TABLE, 10_000);
  assert.equal(TABLE_FULL_MESSAGE, "This table is full: 10,000 entries max.");
  assert.equal(FIELDS_FULL_MESSAGE, "A table can have at most 10 columns.");
  assert.equal(TABLES_FULL_MESSAGE, "An app can have at most 3 tables.");
});

test("a capture view read from JSON fits CaptureResponse with ISO timestamps", () => {
  const at = new Date(0).toISOString();
  const capture: CaptureDTO = {
    id: "c1",
    tenantId: "t1",
    kind: "text",
    mediaKey: null,
    transcript: "coffee 5",
    decision: {},
    extraction: {},
    entries: [{ item: "coffee" }],
    confidence: 0.9,
    status: "processing",
    stage: "routed",
    stageDetail: { table: "Expenses", app: "Money" },
    collectionId: null,
    recordIds: [],
    error: null,
    timings: {},
    clientKey: null,
    appId: null,
    userId: null,
    attempts: 0,
    updatedAt: at,
    createdAt: at,
  };
  const step: CaptureStep = "deciding";
  const field: FieldLike = { key: "item", label: "Item", type: "text", options: {} };
  const view: CaptureResponse = JSON.parse(JSON.stringify({ capture, stage: step, transcript: "coffee 5" }));
  assert.equal(view.capture.createdAt, "1970-01-01T00:00:00.000Z");
  assert.equal(view.stage, "deciding");
  assert.equal(field.type, "text");
});
