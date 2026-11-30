// The app pages a swipe moves between (board v93, round 50): the shelf's order, where a swipe lands, when a drag goes,
// the first page's hint, and how a page a swipe brought comes in.
import {
  commits,
  enterFrom,
  hintWords,
  pageOrder,
  resetHint,
  swipes,
  swipeTarget,
  takeEntry,
  takeHint,
} from "@/features/app/pages";

const APPS = [
  { slug: "expenses", name: "Expenses", extra: 1 },
  { slug: "todo", name: "To-do" },
  { slug: "todo", name: "To-do again" },
  { slug: "", name: "Nameless" },
];

test("the order is the shelf's, each app once", () => {
  expect(pageOrder(APPS)).toEqual([
    { slug: "expenses", name: "Expenses" },
    { slug: "todo", name: "To-do" },
  ]);
  expect(pageOrder(undefined)).toEqual([]);
});

test("a swipe lands on the next or earlier app, and nowhere past the ends", () => {
  const order = pageOrder(APPS);
  expect(swipeTarget(order, "expenses", "next")?.slug).toBe("todo");
  expect(swipeTarget(order, "todo", "prev")?.slug).toBe("expenses");
  expect(swipeTarget(order, "expenses", "prev")).toBeNull();
  expect(swipeTarget(order, "todo", "next")).toBeNull();
  expect(swipeTarget(order, "gym", "next")).toBeNull();
});

test("only two apps or more swipe, and only from one of them", () => {
  const order = pageOrder(APPS);
  expect(swipes(order, "todo")).toBe(true);
  expect(swipes(order, "gym")).toBe(false);
  expect(swipes(order.slice(0, 1), "expenses")).toBe(false);
});

test("a drag goes past a quarter of the width, or past 40 pt made fast", () => {
  expect(commits(-99, 393, 0)).toBe(true);
  expect(commits(-98, 393, 0)).toBe(false);
  expect(commits(41, 393, 0.6)).toBe(true);
  expect(commits(40, 393, 2)).toBe(false);
  expect(commits(60, 393, 0.4)).toBe(false);
});

test("the first page opened says the next app, else the one before, once a launch", () => {
  const order = pageOrder(APPS);
  expect(hintWords(order, "expenses")).toBe("Swipe for To-do");
  expect(hintWords(order, "todo")).toBe("Swipe for Expenses");
  expect(hintWords(order.slice(0, 1), "expenses")).toBeNull();
  resetHint();
  expect(takeHint()).toBe(true);
  expect(takeHint()).toBe(false);
});

test("a page a swipe brought slides in from that side once; any other opening has no side", () => {
  enterFrom("todo", "next");
  expect(takeEntry("expenses")).toBeNull();
  expect(takeEntry("todo")).toBe("next");
  expect(takeEntry("todo")).toBeNull();
});
