/**
 * The held picker's pure half (capture/held-places.ts, capture/distribution.ts), shared by the web HeldConfirm and
 * Distribution and the Expo app's held sheet: which places are offered and under what names, "Another app…" grouped
 * by app, the bodies POST /api/captures/:id takes, and the distribution bar's segments.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Value } from "@sinclair/typebox/value";
import { CONTRACTS } from "../src/api/contracts";
import {
  confirmBody,
  DISCARD_BODY,
  groupByApp,
  offeredPlaces,
  otherPlaces,
  pickApps,
  placeFields,
  rowName,
} from "../src/capture/held-places";
import { distributionSegments, OTHER_LABEL, tableChoices } from "../src/capture/distribution";
import type { CaptureResponse, FieldDTO, HeldPlaceOption } from "../src/domain/dto";

const field = (key: string, type: FieldDTO["type"]): FieldDTO => ({
  id: key,
  tenantId: "t",
  collectionId: "col-1",
  key,
  label: key,
  type,
  required: false,
  options: {},
  description: "",
  position: 0,
});
const place = (collectionId: string, appId: string, appName: string, label: string): HeldPlaceOption => ({
  collectionId,
  label,
  appId,
  appName,
  appSlug: appName.toLowerCase(),
  appIcon: null,
  appIconColor: null,
});

function held(over: Partial<CaptureResponse["capture"]> = {}, rest: Partial<CaptureResponse> = {}): CaptureResponse {
  return {
    capture: {
      id: "cap-1",
      tenantId: "t",
      kind: "voice",
      mediaKey: null,
      transcript: "nasi lemak 12",
      decision: {
        suggestions: [
          { collectionId: "col-2", appName: "Food", label: "Meals", probability: 0.3 },
          {
            collectionId: "col-1",
            appName: "Money",
            label: "Expenses",
            probability: 0.6,
            entries: [{ item: "nasi lemak" }],
          },
          { collectionId: "col-2", appName: "Food", label: "Meals", probability: 0.1 },
        ],
      },
      extraction: {},
      entries: [],
      confidence: 0.6,
      status: "needs_confirmation",
      stage: null,
      stageDetail: null,
      collectionId: null,
      recordIds: [],
      ...over,
    } as CaptureResponse["capture"],
    places: [
      place("col-1", "a1", "Money", "Expenses"),
      place("col-2", "a2", "Food", "Meals"),
      place("col-3", "a3", "Gym", "Workouts"),
      place("col-4", "a3", "Gym", "Runs"),
      place("col-5", "a4", "Books", "Books"),
    ],
    ...rest,
  };
}

test("held places: offered most likely first, one per table, under current names, with the entry built for each", () => {
  const offered = offeredPlaces(held());
  assert.deepEqual(
    offered.map((p) => [p.collectionId, p.appName, p.label, p.appSlug, p.rows]),
    [
      ["col-1", "Money", "Expenses", "money", [{ item: "nasi lemak" }]],
      ["col-2", "Food", "Meals", "food", undefined],
    ],
  );
});

test("pick apps: every app, the offered ones first, each with all its tables (offered first, with their entry)", () => {
  const apps = pickApps(held());
  assert.deepEqual(
    apps.map((a) => [a.appId, a.appName, a.tables.map((t) => t.collectionId)]),
    [
      ["a1", "Money", ["col-1"]],
      ["a2", "Food", ["col-2"]],
      ["a3", "Gym", ["col-3", "col-4"]],
      ["a4", "Books", ["col-5"]],
    ],
  );
  assert.deepEqual(apps[0].tables[0].rows, [{ item: "nasi lemak" }]);
  // Before the person's places are known, the offered places alone, one app each.
  assert.deepEqual(
    pickApps({ ...held(), places: undefined }).map((a) => a.appName),
    ["Money", "Food"],
  );
});

test("held places: a table deleted since is not offered; without the list, stored names stand", () => {
  const r = held();
  assert.deepEqual(
    offeredPlaces({ ...r, places: r.places!.filter((p) => p.collectionId !== "col-2") }).map((p) => p.collectionId),
    ["col-1"],
  );
  const bare = offeredPlaces({ ...r, places: undefined });
  assert.deepEqual(
    bare.map((p) => [p.appName, p.label, p.appSlug]),
    [
      ["Money", "Expenses", ""],
      ["Food", "Meals", ""],
    ],
  );
});

test("held places: an older capture offers the table it was held under, its own entries and the collection's names", () => {
  const r = held(
    { decision: {}, collectionId: "col-9", entries: [{ amount: 3 }] },
    {
      places: undefined,
      collection: {
        id: "col-9",
        key: "k",
        label: "Bills",
        appSlug: "home",
        appName: "Home",
        fields: [field("amount", "currency")],
      },
    },
  );
  assert.deepEqual(offeredPlaces(r), [
    {
      collectionId: "col-9",
      appName: "Home",
      label: "Bills",
      appSlug: "home",
      appIcon: null,
      appIconColor: null,
      rows: [{ amount: 3 }],
    },
  ]);
  assert.deepEqual(
    placeFields(r, "col-9").map((f) => f.key),
    ["amount"],
  );
  assert.deepEqual(placeFields(r, "col-1"), []);
});

test("held places: every other table, grouped by app, one-table apps before the headed ones, for 'Another app…'", () => {
  const r = held();
  const others = otherPlaces(r, offeredPlaces(r));
  // Gym is listed first but has two tables (drawn under a "Gym" heading): Books must not follow it and read as a Gym table.
  assert.deepEqual(
    others.map((a) => [a.appName, a.tables.map((t) => t.label)]),
    [
      ["Books", ["Books"]],
      ["Gym", ["Workouts", "Runs"]],
    ],
  );
  assert.deepEqual(groupByApp([]), []);
});

test("held places: the bodies match POST /api/captures/:id's contract", () => {
  const schema = CONTRACTS.captureAction.request!;
  assert.deepEqual(confirmBody("col-1"), { action: "confirm", collectionId: "col-1", entries: [] });
  assert.ok(Value.Check(schema, confirmBody("col-1", [{ item: "x" }])));
  assert.ok(Value.Check(schema, DISCARD_BODY));
});

test("held places: a saved row is named by its first filled text value, else its first filled value", () => {
  const fields = [field("amount", "currency"), field("item", "text")];
  assert.equal(rowName(fields, { amount: 3, item: "kopi" }), "kopi");
  assert.equal(rowName(fields, { amount: 3, item: "" }), "3");
  assert.equal(rowName(fields, {}), "Entry");
});

test("distribution: largest first, small and surplus options merged into 'other', the chosen one kept", () => {
  const segments = distributionSegments({ A: 0.5, B: 0.2, C: 0.12, D: 0.1, E: 0.05, F: 0.03 }, "F")!;
  assert.deepEqual(
    segments.map((s) => [s.label, s.percent, s.picked]),
    [
      ["A", 50, false],
      ["B", 20, false],
      ["C", 12, false],
      ["D", 10, false],
      ["F", 3, true],
      [OTHER_LABEL, 5, false],
    ],
  );
  assert.ok(Math.abs(segments.reduce((s, x) => s + x.share, 0) - 1) < 1e-9);
  assert.equal(distributionSegments({ A: 1 }, "A"), null);
  assert.equal(distributionSegments(undefined, null), null);
});

test("distribution: pickable keeps every named option however small; 'none of these' reads as chosen for null", () => {
  const segments = distributionSegments({ A: 0.9, B: 0.02, "none of these": 0.08 }, null, true)!;
  assert.deepEqual(
    segments.map((s) => [s.label, s.picked, s.pickable]),
    [
      ["A", false, true],
      ["none of these", true, false],
      ["B", false, true],
    ],
  );
});

test("distribution: tableChoices names tables by app (App › Table when one app offers two) and keeps 'other'", () => {
  const c = tableChoices([
    { collectionId: "c1", app: "Money", table: "Expenses", p: 0.38 },
    { collectionId: "c2", app: "Gym", table: "Workouts", p: 0.2 },
    { collectionId: "c3", app: "Gym", table: "Runs", p: 0.1 },
  ]);
  assert.deepEqual(Object.keys(c.probabilities), ["Money", "Gym › Workouts", "Gym › Runs", OTHER_LABEL]);
  assert.ok(Math.abs(c.probabilities[OTHER_LABEL] - 0.32) < 1e-9);
  assert.equal(c.label("c3"), "Gym › Runs");
  assert.equal(c.idOf("Money"), "c1");
  assert.equal(c.label("nope"), null);
});
