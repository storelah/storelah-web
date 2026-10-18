/**
 * The shared Modal (onboarding, delete-app and delete-component confirms, remove column, publish template) must cover
 * everything behind it. It used to sit at z-50, the same as the record dock, and the dock came later in the page, so
 * the record orb and "Type instead" stayed sharp and pressable over the backdrop: "Type instead" opened the composer
 * while the onboarding dialog was still up. No database needed: it reads the component sources.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8");

/** Every z-index a source sets with Tailwind (`z-50`, `z-[60]`). */
function zIndexes(src: string): number[] {
  return [...src.matchAll(/(?<![\w-])z-(?:\[(\d+)\]|(\d+))(?![\w\]-])/g)].map((m) => Number(m[1] ?? m[2]));
}

const modal = read("src/components/ui/Modal.tsx");

test("the Modal is portalled to the body, so a parent's stacking context cannot trap it under the dock", () => {
  assert.match(modal, /createPortal\(/);
  assert.match(modal, /document\.body/);
});

for (const file of ["src/components/CaptureDock.tsx", "src/components/AppsGrid.tsx", "src/components/TabBar.tsx"]) {
  test(`the Modal sits above every layer in ${file}`, () => {
    const mine = zIndexes(modal);
    const theirs = zIndexes(read(file));
    assert.ok(mine.length > 0, "the Modal must set a z-index");
    assert.ok(theirs.length > 0, `expected z-indexes in ${file}`);
    assert.ok(Math.max(...mine) > Math.max(...theirs), `Modal z ${Math.max(...mine)} must be above ${file}'s z ${Math.max(...theirs)}`);
  });
}
