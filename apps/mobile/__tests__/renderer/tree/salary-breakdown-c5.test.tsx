// A build on catalogue 5 doesn't know revision 10's `breakdown` block: Salary breakdown's tree falls back to revision 9's
// bar and key rows, so the card still draws (scripts/templates-upgrade.ts takes every app to revision 10 at the deploy,
// before such a build sees it).
import { screen } from "@testing-library/react-native";

import { SALARY_BREAKDOWN } from "@storelah/shared/templates/expenses";

import { drawCards, NOW, TODAY_DATA } from "../../../test-utils/tree-fixture";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
// The blocks a catalogue 5 build draws: all of this build's but `breakdown`. Read when a card draws, as the views do,
// since the module is still loading when the mock is made.
jest.mock("@/renderer/tree", () => {
  const actual = jest.requireActual("@/renderer/tree");
  return new Proxy(actual, {
    get: (target, key) => {
      if (key !== "TREE_BLOCKS") return target[key];
      const { breakdown: _, ...older } = target.TREE_BLOCKS;
      return older;
    },
  });
});

test("Salary breakdown draws revision 9's bar and key rows from its fallback", () => {
  drawCards([{ id: "s", config: SALARY_BREAKDOWN.config, data: { ...TODAY_DATA, now: NOW } }]);
  expect(screen.getByTestId("bar-Commitments")).toHaveStyle({ flexGrow: 2030 });
  expect(screen.getByTestId("bar-Kept")).toHaveStyle({ flexGrow: 464 });
  expect(screen.queryByTestId("tree-bar")).toBeNull();
  expect(screen.getByText("2,030")).toBeTruthy();
});
