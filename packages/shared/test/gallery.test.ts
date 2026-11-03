import assert from "node:assert/strict";
import { test } from "node:test";

import {
  bylineOf,
  cardMeta,
  FEATURED_TEMPLATE_SLUGS,
  featured,
  galleryView,
  usesLabel,
} from "../src/templates/gallery";
import { defaultSpecs } from "./seeded";

type T = { slug: string; isDefault: boolean };
const t = (slug: string, isDefault = true): T => ({ slug, isDefault });
const slugs = (list: T[]) => list.map((x) => x.slug);

// The old defaults, Expenses among them, in seed order, and someone's own.
const published = [
  t("exercise"),
  t("gym-dashboard"),
  t("shop-sales"),
  t("personal-finance"),
  t("habit-tracker"),
  t("booth-orders"),
  t("work-list"),
  t("medication-schedule"),
  t("todo-list"),
  t("expense-tracker"),
  t("my-gym-3fa9c1", false),
];
const mine = [t("mine-b70e24", false)];

test("Expenses is the one featured template", () => {
  assert.deepEqual([...FEATURED_TEMPLATE_SLUGS], ["personal-finance"]);
});

test("every featured template is one Storelah seeds, and the seed writes no other", async () => {
  const seeded = (await defaultSpecs()).map((d) => d.slug);
  assert.deepEqual(seeded, [...FEATURED_TEMPLATE_SLUGS]);
});

test("featured keeps only Expenses, and never a community template with its slug", () => {
  assert.deepEqual(slugs(featured(published)), ["personal-finance"]);
  assert.deepEqual(slugs(featured([t("personal-finance", false), t("exercise"), t("todo-list")])), []);
  assert.deepEqual(featured([t("habit-tracker"), t("gym-dashboard")]), []);
});

test("galleryView lists Expenses under All and the reader's own under Yours", () => {
  const all = galleryView(published, mine, "all");
  assert.deepEqual(all.chips, [
    { value: "all", label: "All" },
    { value: "yours", label: "Yours" },
  ]);
  assert.equal(all.active, "all");
  assert.deepEqual(slugs(all.shown), [...FEATURED_TEMPLATE_SLUGS]);
  assert.deepEqual(slugs(galleryView(published, mine, "yours").shown), ["mine-b70e24"]);
});

test("galleryView falls back to All for a chip that is not offered", () => {
  for (const asked of ["yours", "health", "starters", "nonsense"]) {
    const view = galleryView(published, [], asked);
    assert.equal(view.active, "all", asked);
    assert.equal(view.shown.length, 1);
  }
  assert.deepEqual(
    galleryView(published, [], "all").chips.map((c) => c.value),
    ["all"],
  );
});

test("usesLabel says how often a template was used in plain words", () => {
  assert.equal(usesLabel(0), "New");
  assert.equal(usesLabel(1), "1 use");
  assert.equal(usesLabel(14), "14 uses");
  assert.equal(usesLabel(1200), "1,200 uses");
});

const credited = { isDefault: true, authorName: "Storelah", status: "published", adoptCount: 14 };

test("cardMeta credits Storelah's own templates to Storelah, verified, with the uses", () => {
  assert.deepEqual(cardMeta(credited), {
    author: { name: "Storelah", official: true, initial: "S" },
    uses: "14 uses",
  });
  // A default is Storelah's whatever its author column says.
  assert.equal(cardMeta({ ...credited, authorName: "seed" }).author.name, "Storelah");
});

test("cardMeta credits someone's template to them by name, never verified; Draft for a draft", () => {
  assert.deepEqual(cardMeta({ ...credited, isDefault: false, authorName: " ada ", adoptCount: 1 }), {
    author: { name: "ada", official: false, initial: "A" },
    uses: "1 use",
  });
  assert.equal(cardMeta({ ...credited, isDefault: false, status: "draft" }).uses, "Draft");
  assert.deepEqual(cardMeta({ ...credited, isDefault: false, authorName: "  " }).author, {
    name: "Someone",
    official: false,
    initial: "?",
  });
  // A name that starts with an emoji keeps the whole character, not half of it.
  assert.equal(cardMeta({ ...credited, isDefault: false, authorName: "😀 Ada" }).author.initial, "😀");
  // Calling yourself Storelah does not make a template official.
  assert.equal(cardMeta({ ...credited, isDefault: false, authorName: "Storelah" }).author.official, false);
});

test("bylineOf never names Storelah", () => {
  assert.equal(bylineOf(credited), "14 uses");
  assert.equal(bylineOf({ ...credited, isDefault: false, authorName: "Ada", adoptCount: 3 }), "Ada · 3 uses");
  assert.equal(bylineOf({ ...credited, isDefault: false, authorName: "Ada", status: "draft" }), "Draft by Ada");
});
