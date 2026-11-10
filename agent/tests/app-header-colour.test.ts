/**
 * The colours of an app's header on the web (src/components/app-data/colour.ts): each template's own paper, and the
 * tab switch's track and hover on it, on which the white labels read at 4.5:1 (WCAG AA for their 16 px), whatever the
 * paper. Pure: no database.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { contrast } from "@storelah/shared/theme/palettes";
import { COLORS } from "@storelah/shared/theme/tokens";
import { headerPaper, headerTrack } from "@/components/app-data/colour";

const app = (templateSlug: string | null) => ({ templateSlug, color: null, themed: true });

describe("an app's header on the web", () => {
  test("Expenses is cyan and To-do orange; any other app with no colour of its own is storelah blue", () => {
    assert.equal(headerPaper(app("personal-finance")), COLORS.paperExpenses);
    assert.equal(headerPaper(app("todo")), COLORS.paperTodo);
    assert.equal(headerPaper(app(null)), COLORS.brand);
  });

  test("the tab labels read at 4.5:1 on the switch's track and its hover, on every paper", () => {
    for (const paper of [COLORS.paperExpenses, COLORS.paperTodo, COLORS.paper, COLORS.brand]) {
      const { track, hover } = headerTrack(paper);
      assert.ok(contrast(COLORS.paperInk, track) >= 4.5, `${paper}: track ${track}`);
      assert.ok(contrast(COLORS.paperInk, hover) >= 4.5, `${paper}: hover ${hover}`);
    }
    // To-do's orange keeps the 20% veil it was tuned on; Expenses' cyan needs 30%.
    assert.equal(headerTrack(COLORS.paperTodo).track, "#c65206");
    assert.equal(headerTrack(COLORS.paperExpenses).track, "#007e97");
  });
});
