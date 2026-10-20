import assert from "node:assert/strict";
import { test } from "node:test";

import { rowName } from "../src/capture/held-places";
import type { FieldLike } from "../src/domain/dto";
import { formatValue } from "../src/format";
import {
  asLocation,
  coordsText,
  deviceLocation,
  fillLocation,
  locationText,
  mapsUrl,
  placeDraft,
  placeLabel,
  samePlace,
  captureRowEntries,
  shouldLocate,
  stripDevicePlaces,
  syncPlaceDraft,
  typePlace,
  withRecordPlaces,
  wantsLocation,
} from "../src/location";
import { describeFields } from "../src/registry/fields";
import { validateRecord } from "../src/registry/validate";

const RUNS: FieldLike[] = [
  { key: "date", label: "Date", type: "date", options: { defaultNow: true } },
  { key: "distance", label: "Distance", type: "number", options: { unit: "km" } },
  { key: "where", label: "Where", type: "location", options: {} },
  { key: "note", label: "Note", type: "text", options: {} },
];
const TITIWANGSA = { lat: 3.1789, lng: 101.7036, accuracy: 12.4, label: "Taman Tasik Titiwangsa, Kuala Lumpur" };

test("a location value: words, coordinates or both; anything else is no location", () => {
  assert.deepEqual(asLocation("  KLCC Park "), { label: "KLCC Park" });
  assert.deepEqual(asLocation({ label: "Home", lat: "3.1", lng: 101.5, accuracy: 9.6 }), {
    label: "Home",
    lat: 3.1,
    lng: 101.5,
    accuracy: 10,
  });
  assert.deepEqual(
    asLocation({ lat: 3.1789, lng: 101.7036 }),
    { label: "3.17890, 101.70360", lat: 3.1789, lng: 101.7036 },
    "no words: the coordinates as text",
  );
  assert.deepEqual(
    asLocation({ label: "Bad", lat: 91, lng: 0 }),
    { label: "Bad" },
    "coordinates out of range are dropped",
  );
  for (const nothing of [null, undefined, "", "   ", 5, [], {}, { lat: 3 }]) assert.equal(asLocation(nothing), null);
  assert.equal(coordsText(3.1789, 101.7036), "3.17890, 101.70360");
});

test("the Google Maps link: coordinates when there are some, else the words as a search", () => {
  assert.equal(
    mapsUrl({ label: "Titiwangsa", lat: 3.1789, lng: 101.7036 }),
    "https://www.google.com/maps/search/?api=1&query=3.1789%2C101.7036",
  );
  assert.equal(
    mapsUrl("Village Park, Damansara"),
    "https://www.google.com/maps/search/?api=1&query=Village%20Park%2C%20Damansara",
  );
  assert.equal(mapsUrl(null), null);
});

test("a location field validates as { label, lat?, lng?, accuracy? }; typed words become a label", () => {
  const typed = validateRecord(RUNS, { distance: 5, where: "KLCC Park" });
  assert.ok(typed.ok);
  assert.deepEqual(typed.value.where, { label: "KLCC Park" });

  const device = validateRecord(RUNS, {
    where: { label: "Titiwangsa", lat: "3.1789", lng: 101.7036, extra: "dropped" },
  });
  assert.ok(device.ok);
  assert.deepEqual(device.value.where, { label: "Titiwangsa", lat: 3.1789, lng: 101.7036 });

  const empty = validateRecord(RUNS, { distance: 5, where: "" });
  assert.ok(empty.ok);
  assert.equal(empty.value.where, null, "no place is null, like any other empty value");

  assert.equal(validateRecord(RUNS, { where: 42 }).ok, false, "a number is not a place");
  assert.equal(validateRecord(RUNS, { where: "x".repeat(400) }).ok, true, "a long label is cut, not refused");
  assert.match(describeFields(RUNS as never), /where \(location\): Where\. A place/);
});

test("formatValue and rowName read a place as its words: a run is named by where it was, not its note", () => {
  assert.equal(formatValue({ label: "KLCC Park", lat: 3.15, lng: 101.71 }, RUNS[2]), "KLCC Park");
  assert.equal(locationText("Titiwangsa"), "Titiwangsa");
  const run = {
    date: "2026-10-19",
    distance: 5,
    where: { label: "Titiwangsa Lake", lat: 3.1789, lng: 101.7036 },
    note: "Not bad",
  };
  assert.equal(rowName(RUNS, run), "Titiwangsa Lake");
  assert.equal(rowName(RUNS, { ...run, where: null }), "Not bad", "no place: the note still names it");
  const expense: FieldLike[] = [
    { key: "item", label: "Item", type: "text", options: {} },
    { key: "where", label: "Where", type: "location", options: {} },
  ];
  assert.equal(
    rowName(expense, { item: "Nasi lemak", where: { label: "Village Park" } }),
    "Nasi lemak",
    "a named entry keeps its name",
  );
});

test("fillLocation: the device fills an empty place; a place said keeps its words, with coordinates only when it is the same place", () => {
  const empty = fillLocation(RUNS, { distance: 5, where: null }, TITIWANGSA);
  assert.deepEqual(empty?.where, {
    label: "Taman Tasik Titiwangsa, Kuala Lumpur",
    lat: 3.1789,
    lng: 101.7036,
    accuracy: 12,
  });

  const said = fillLocation(RUNS, { where: { label: "Titiwangsa lake" } }, TITIWANGSA);
  assert.deepEqual(
    said?.where,
    { label: "Titiwangsa lake", lat: 3.1789, lng: 101.7036, accuracy: 12, said: true },
    "same place: its words, the device's coordinates",
  );

  assert.equal(
    fillLocation(RUNS, { where: { label: "KLCC Park" } }, TITIWANGSA),
    null,
    "a different place stays without coordinates",
  );
  assert.equal(
    fillLocation(RUNS, { where: { label: "Titiwangsa" } }, { lat: 3.1789, lng: 101.7036 }),
    null,
    "no device place (the web): a place said stays as said",
  );
  assert.equal(
    fillLocation(RUNS, { where: { label: "Here", lat: 1, lng: 2 } }, TITIWANGSA),
    null,
    "coordinates already there are kept",
  );
  assert.equal(
    fillLocation([{ key: "note", type: "text" }], { note: "x" }, TITIWANGSA),
    null,
    "no location field, nothing attached",
  );

  assert.deepEqual(
    deviceLocation({ lat: 3.1789, lng: 101.7036 }),
    { label: "3.17890, 101.70360", lat: 3.1789, lng: 101.7036 },
    "the web, without a geocoder",
  );
});

test("samePlace: a distinctive word in common, never just 'park' or 'Kuala Lumpur'", () => {
  assert.ok(samePlace("KLCC Park", "KLCC, Kuala Lumpur"));
  assert.ok(samePlace("Titiwangsa", "Taman Tasik Titiwangsa, Kuala Lumpur"));
  assert.ok(!samePlace("Bukit Kiara park", "KLCC Park, Kuala Lumpur"));
  assert.ok(!samePlace("Kuala Lumpur", "Kuala Lumpur"));
});

test("shouldLocate: only a table with a place, an entry without coordinates, made in the last 10 minutes", () => {
  const now = Date.parse("2026-10-19T08:00:00Z");
  const fields = RUNS.map(({ key, type }) => ({ key, type }));
  assert.ok(shouldLocate(fields, [{ where: null }], now - 5_000, now));
  assert.ok(
    shouldLocate(fields, [{ where: { label: "Titiwangsa" } }], now - 5_000, now),
    "a place said may still get its coordinates",
  );
  assert.ok(!shouldLocate(fields, [{ where: { label: "x", lat: 1, lng: 2 } }], now - 5_000, now));
  assert.ok(
    !shouldLocate(fields, [{ where: null }], now - 11 * 60_000, now),
    "sent long after it was made: where the phone is now is not where it was",
  );
  assert.ok(!shouldLocate([{ key: "item", type: "text" }], [{ item: "x" }], now, now), "no location field: never asks");
  assert.ok(!wantsLocation(undefined));
});

test("placeLabel: a reverse geocode as one line, the street when the name is only a number", () => {
  assert.equal(
    placeLabel({ name: "Taman Tasik Titiwangsa", city: "Kuala Lumpur", district: null }),
    "Taman Tasik Titiwangsa, Kuala Lumpur",
  );
  assert.equal(
    placeLabel({ name: "12", streetNumber: "12", street: "Jalan Ampang", city: "Kuala Lumpur" }),
    "Jalan Ampang, Kuala Lumpur",
  );
  assert.equal(
    placeLabel({ name: "KLCC", district: "KLCC", city: "Kuala Lumpur" }),
    "KLCC, Kuala Lumpur",
    "an area the name already says is skipped",
  );
  assert.equal(
    placeLabel({ name: "84, Jalan Kuantan", streetNumber: "84", street: "Jalan Kuantan", city: "Kuala Lumpur" }),
    "Jalan Kuantan, Kuala Lumpur",
    "the simulator's geocoder: number and street",
  );
  assert.equal(placeLabel({}), null, "nothing known: the caller falls back to coordinates");
});

test("a place input keeps the text as typed: 'KLCC Park' typed key by key keeps its space", () => {
  // The input (web LocationInput) reports each keystroke and gets the value back from its parent's state.
  let value: unknown = null;
  let draft = placeDraft(value);
  for (const key of "KLCC Park") {
    draft = typePlace(draft.text + key);
    value = draft.stored;
    draft = syncPlaceDraft(draft, value);
  }
  assert.equal(draft.text, "KLCC Park");
  assert.equal(locationText(value), "KLCC Park", "trimmed only when read as a place");
  // A value set from elsewhere (Use current location, a reset after saving) replaces the text.
  const here = { label: "Taman Tasik Titiwangsa", lat: 3.1789, lng: 101.7036 };
  assert.equal(syncPlaceDraft(draft, here).text, "Taman Tasik Titiwangsa");
  assert.equal(syncPlaceDraft(draft, undefined).text, "");
  assert.equal(typePlace("").stored, null, "an emptied input is no place");
});

test("capture-row copies keep no device place; Notifications reads the place from the record", () => {
  const row = { distance: 5, where: { label: "Titiwangsa", lat: 3.1789, lng: 101.7036 }, note: "x" };
  assert.deepEqual(stripDevicePlaces(row), { distance: 5, where: null, note: "x" });
  const said = { where: { label: "KLCC Park" } };
  assert.equal(stripDevicePlaces(said), said, "a place said (no coordinates) stays");
  assert.deepEqual(
    stripDevicePlaces({ where: { label: "Titiwangsa lake", lat: 3.1789, lng: 101.7036, said: true } }),
    { where: { label: "Titiwangsa lake" } },
    "the person's own words stay, the device's coordinates go",
  );
  assert.deepEqual(captureRowEntries([row, said]), [{ distance: 5, where: null, note: "x" }, said]);
  assert.deepEqual(captureRowEntries(null), []);
  const fields = [
    { key: "distance", type: "number" },
    { key: "where", type: "location" },
  ];
  const rows = [
    { distance: 5, where: null },
    { distance: 3, where: { label: "KLCC Park" } },
  ];
  const records = [{ distance: 6, where: { label: "Titiwangsa", lat: 3.1789, lng: 101.7036 } }, null];
  assert.deepEqual(
    withRecordPlaces(fields, rows, records),
    [
      { distance: 5, where: { label: "Titiwangsa", lat: 3.1789, lng: 101.7036 } },
      { distance: 3, where: { label: "KLCC Park" } },
    ],
    "only the place comes from the record; a deleted record leaves the row as saved",
  );
});

test("reviseData: the held drawer sends a place as a location value, never an unsupported shape", async () => {
  const { reviseData } = await import("../src/voice/contracts");
  assert.deepEqual(
    reviseData({
      distance: "5",
      done: true,
      gone: null,
      where: { label: " Titiwangsa ", lat: 3.1789, lng: 101.7036, extra: 1 },
      list: [1],
      bad: {},
    }),
    { distance: "5", done: true, gone: null, where: { label: "Titiwangsa", lat: 3.1789, lng: 101.7036 } },
  );
});

test("capturedAt: the recording time when the client sent one, else when the server took it", async () => {
  const { capturedAt } = await import("../src/location");
  assert.equal(
    capturedAt({ recordedAt: "2026-10-19T07:00:00.000Z", createdAt: "2026-10-19T09:00:00.000Z" }),
    Date.parse("2026-10-19T07:00:00.000Z"),
  );
  assert.equal(
    capturedAt({ recordedAt: null, createdAt: "2026-10-19T09:00:00.000Z" }),
    Date.parse("2026-10-19T09:00:00.000Z"),
  );
  assert.equal(capturedAt({ createdAt: new Date(5) }), 5);
});

test("custom icon cases compare a place by its words", async () => {
  const { iconFor } = await import("../src/render/custom");
  const item = {
    type: "icon",
    icon: "run",
    cases: [{ field: "where", equals: "KLCC Park", icon: "trophy", tone: "ok" }],
  } as never;
  assert.equal(iconFor(item, { where: { label: "KLCC Park", lat: 3.15, lng: 101.71 } }).icon, "trophy");
  assert.equal(iconFor(item, { where: { label: "Titiwangsa" } }).icon, "run");
});

test("placeWords: a place's words for a model or speech, never its coordinates", async () => {
  const { placeWords } = await import("../src/location");
  assert.equal(placeWords({ label: "Taman Tasik Titiwangsa", lat: 3.1789, lng: 101.7036 }), "Taman Tasik Titiwangsa");
  assert.equal(placeWords(deviceLocation({ lat: 3.1789, lng: 101.7036 })), "", "no name: the label is its coordinates");
  assert.equal(placeWords({ label: "3.17890, 101.70360" }), "", "coordinates kept as words without the fields");
  assert.equal(placeWords("-3.1, 101.7"), "", "a legacy string of coordinates");
  assert.equal(placeWords("KLCC Park"), "KLCC Park", "a legacy string name");
  assert.equal(placeWords("Jalan 2, Section 13"), "Jalan 2, Section 13", "numbers inside a name stay");
  assert.equal(placeWords(null), "");
});

test("Plus Codes and other ways of writing coordinates are never a place's words", async () => {
  const { placeWords } = await import("../src/location");
  assert.equal(
    placeLabel({ name: "5QG4+8R", street: "Jalan Kuantan", city: "Kuala Lumpur" }),
    "Jalan Kuantan, Kuala Lumpur",
  );
  assert.equal(placeLabel({ name: "5QG4+8R", city: "Kuala Lumpur" }), "Kuala Lumpur");
  assert.equal(placeWords({ label: "5QG4+8R" }), "");
  assert.equal(placeWords({ label: "5QG4+8R, Kuala Lumpur", lat: 3.1, lng: 101.7 }), "Kuala Lumpur");
  assert.equal(placeWords("Kuala Lumpur 6PH57VP3+PR"), "Kuala Lumpur");
  for (const coords of [
    "3.1789 101.7036",
    "(3.1789; 101.7036)",
    "+3.1789,-101.7036",
    "3.1789° N, 101.7036° E",
    "3.1789°N 101.7036°E",
  ]) {
    assert.equal(placeWords(coords), "", coords);
  }
  for (const name of ["7-Eleven", "1 Utama", "Jalan 2, Section 13", "KLCC Park"]) assert.equal(placeWords(name), name);
});

test("an input never offers a nameless place's coordinates for editing", async () => {
  const { placeInputText, isUnnamedHere } = await import("../src/location");
  const nameless = deviceLocation({ lat: 3.1789, lng: 101.7036 });
  assert.equal(placeInputText(nameless), "");
  assert.equal(isUnnamedHere(nameless), true);
  assert.equal(placeDraft(nameless).text, "");
  assert.equal(placeInputText({ label: "KLCC Park", lat: 3.15, lng: 101.71 }), "KLCC Park");
  assert.equal(isUnnamedHere({ label: "KLCC Park", lat: 3.15, lng: 101.71 }), false);
  assert.equal(placeInputText("KLCC Park"), "KLCC Park");
});

test("placeWords and placeLabel stay fast on long and adversarial labels (no regex backtracking blowup)", async () => {
  const { placeWords } = await import("../src/location");
  const pad = (n: number) => " ".repeat(n);
  const attacks = [
    `1${pad(30)}2${pad(30)}Cafe`,
    `1${pad(149)}2${pad(149)}x`,
    `(${pad(100)}3.1${pad(100)}°${pad(50)}N${pad(40)}`,
    `${"1 ".repeat(150)}x`,
    `${"5QG4+".repeat(60)}`,
    `${" , ".repeat(100)}Kuala Lumpur`,
    `${"3".repeat(299)}x`,
  ];
  for (const label of attacks) {
    const started = performance.now();
    placeWords({ label: label.slice(0, 300) });
    placeWords(label.slice(0, 300));
    placeLabel({ name: label.slice(0, 300), city: "Kuala Lumpur" });
    const ms = performance.now() - started;
    assert.ok(ms < 50, `${JSON.stringify(label.slice(0, 20))}… took ${ms.toFixed(1)} ms`);
  }
  assert.equal(placeWords(`3.1789${pad(40)},${pad(40)}101.7036`), "", "collapsed first, still coordinates");
  assert.equal(placeWords(`KLCC${pad(10)}Park`), "KLCC Park");
});

test("touchesPlace: a place set, changed or cleared is the person's; other edits are not", async () => {
  const { touchesPlace } = await import("../src/location");
  const { confirmBody } = await import("../src/capture/held-places");
  const fields = [
    { key: "distance", type: "number" },
    { key: "where", type: "location" },
  ];
  const here = { label: "Titiwangsa", lat: 3.1789, lng: 101.7036 };
  assert.equal(touchesPlace(fields, [{ distance: 5, where: null }], [{ distance: 5, where: here }]), true, "set");
  assert.equal(touchesPlace(fields, [{ distance: 5, where: here }], [{ distance: 5, where: null }]), true, "cleared");
  assert.equal(
    touchesPlace(fields, [{ distance: 5, where: null }], [{ distance: 6, where: null }]),
    false,
    "another value",
  );
  assert.equal(touchesPlace([{ key: "distance", type: "number" }], [{}], [{ distance: 1 }]), false, "no place field");
  assert.deepEqual(confirmBody("t1", [], { placeSet: true }), {
    action: "confirm",
    collectionId: "t1",
    entries: [],
    placeSet: true,
  });
  assert.deepEqual(confirmBody("t1"), { action: "confirm", collectionId: "t1", entries: [] }, "unchanged without it");
});
