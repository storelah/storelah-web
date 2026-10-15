import assert from "node:assert/strict";
import { test } from "node:test";

import type { TemplateCategory } from "../src/domain/enums";
import { galleryView, TEMPLATE_CATEGORY_LABELS } from "../src/templates/gallery";

type T = { slug: string; starter: boolean; isDefault: boolean; category: TemplateCategory };
const t = (slug: string, category: TemplateCategory, over: Partial<T> = {}): T => ({
  slug,
  category,
  starter: false,
  isDefault: false,
  ...over,
});

const starter = t("todo-list", "habits", { starter: true, isDefault: true });
const specific = t("gym", "health", { isDefault: true });
const money = t("budget", "money");
const mine = t("mine", "other");
const slugs = (list: T[]) => list.map((x) => x.slug);

test("galleryView lists starters, then Storelah's, then the community's, with every chip that has a template", () => {
  const all = galleryView([money, specific, starter], [mine], "all");
  assert.deepEqual(
    all.chips.map((c) => c.value),
    ["all", "starters", "health", "money", "habits", "yours"],
  );
  assert.deepEqual(all.chips[2], { value: "health", label: TEMPLATE_CATEGORY_LABELS.health });
  assert.equal(all.active, "all");
  assert.deepEqual(slugs(all.shown), ["todo-list", "gym", "budget"]);
});

test("galleryView filters by chip", () => {
  const published = [money, specific, starter];
  assert.deepEqual(slugs(galleryView(published, [mine], "starters").shown), ["todo-list"]);
  assert.deepEqual(slugs(galleryView(published, [mine], "money").shown), ["budget"]);
  assert.deepEqual(slugs(galleryView(published, [mine], "yours").shown), ["mine"]);
});

test("galleryView falls back to All for a chip that is not offered", () => {
  for (const asked of ["yours", "travel", "starters", "nonsense"]) {
    const view = galleryView([money], [], asked);
    assert.equal(view.active, "all", asked);
    assert.deepEqual(slugs(view.shown), ["budget"]);
  }
  assert.deepEqual(
    galleryView([money], [], "all").chips.map((c) => c.value),
    ["all", "money"],
  );
});

test("galleryView names the chips with the labels it is given", () => {
  const labels = { ...TEMPLATE_CATEGORY_LABELS, money: "Cash" };
  assert.equal(galleryView([money], [], "all", { labels }).chips[1].label, "Cash");
});
