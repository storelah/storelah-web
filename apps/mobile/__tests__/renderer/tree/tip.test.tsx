// A tap detail's bubble: over the words tapped, under them when there's no room, and inside the screen.
import { placeTip } from "@/renderer/tree/Tip";

const screen = { width: 402 };
const size = { width: 100, height: 40 };
const at = (x: number, y: number) => ({ text: "x", x, y, width: 20, height: 10 });

test("sits centred over what was tapped", () => {
  expect(placeTip(at(200, 300), size, screen)).toEqual({ left: 160, top: 252 });
});

test("goes under it when there's no room above", () => {
  expect(placeTip(at(200, 20), size, screen)).toEqual({ left: 160, top: 38 });
});

test("stays inside the screen's sides", () => {
  expect(placeTip(at(0, 300), size, screen).left).toBe(8);
  expect(placeTip(at(390, 300), size, screen).left).toBe(294);
});
