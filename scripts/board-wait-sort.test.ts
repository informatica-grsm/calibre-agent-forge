import assert from "node:assert/strict";
import { test } from "node:test";
import { sortActivitiesByColumnWait } from "../src/core/board-wait-sort";

type Activity = {
  id: string;
  columnEnteredAt: string;
  createdAt: string;
};

const manualOrder: Activity[] = [
  { id: "recent", columnEnteredAt: "2026-12-13T12:00:00.000Z", createdAt: "2026-12-01T12:00:00.000Z" },
  { id: "oldest", columnEnteredAt: "2026-12-09T12:00:00.000Z", createdAt: "2026-12-13T12:00:00.000Z" },
  { id: "middle", columnEnteredAt: "2026-12-11T12:00:00.000Z", createdAt: "2026-12-12T12:00:00.000Z" },
];

test("manual wait sort preserves the existing order without mutating it", () => {
  const sorted = sortActivitiesByColumnWait(manualOrder, "manual");

  assert.deepEqual(sorted.map((activity) => activity.id), ["recent", "oldest", "middle"]);
  assert.deepEqual(manualOrder.map((activity) => activity.id), ["recent", "oldest", "middle"]);
});

test("oldest-first uses current-column entry time instead of creation time", () => {
  const sorted = sortActivitiesByColumnWait(manualOrder, "oldest");

  assert.deepEqual(sorted.map((activity) => activity.id), ["oldest", "middle", "recent"]);
});

test("newest-first reverses current-column wait order", () => {
  const sorted = sortActivitiesByColumnWait(manualOrder, "newest");

  assert.deepEqual(sorted.map((activity) => activity.id), ["recent", "middle", "oldest"]);
});

test("equal entry times keep the user's current manual order", () => {
  const tied = [
    { id: "second", columnEnteredAt: "2026-12-12T12:00:00.000Z", createdAt: "2026-12-01T00:00:00.000Z" },
    { id: "first", columnEnteredAt: "2026-12-12T12:00:00.000Z", createdAt: "2026-12-13T00:00:00.000Z" },
  ];

  assert.deepEqual(sortActivitiesByColumnWait(tied, "oldest").map((activity) => activity.id), ["second", "first"]);
});
