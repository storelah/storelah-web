import assert from "node:assert/strict";
import { test } from "node:test";

import { SHARED_PACKAGE } from "../src/index";

test("the shared package entry resolves", () => {
  assert.equal(SHARED_PACKAGE, "@storelah/shared");
});
