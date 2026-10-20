/**
 * Every app page gates itself with requirePageAccess() (src/lib/access.ts). The (app) layout's gate runs on a full
 * load only: a layout does not render again on a client-side navigation, so a page that read the member with
 * pageMember()/getAccess() and drew its empty state for "no one" showed "No apps yet" or "Nothing here yet" to someone
 * whose session had ended, instead of sending them to sign in again. No database needed: it reads the page sources.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const APP = join(process.cwd(), "src/app/(app)");

function pages(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return pages(path);
    return /^page\.(tsx|ts|jsx|js)$/.test(e.name) ? [path] : [];
  });
}

test("the (app) route group has pages to check", () => {
  assert.ok(pages(APP).length >= 5, `expected the app pages under ${APP}`);
});

for (const file of pages(APP)) {
  const name = relative(APP, file);
  test(`${name} calls requirePageAccess()`, () => {
    const src = readFileSync(file, "utf8");
    assert.match(src, /\brequirePageAccess\(\)/, `${name} must gate itself: the layout's gate does not run on a client-side navigation`);
    assert.doesNotMatch(src, /\bpageMember\(|\bgetAccess\(/, `${name} must not read the member as "maybe no one"; use requirePageAccess()`);
  });
}
