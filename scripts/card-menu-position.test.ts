import test from "node:test";
import assert from "node:assert/strict";
import { clampCardMenu } from "../src/lib/card-menu-position";

test("menu stays inside viewport at each edge", () => {
  assert.deepEqual(clampCardMenu(790, 590, 200, 110, 800, 600), { left: 592, top: 482 });
  assert.deepEqual(clampCardMenu(-10, -5, 200, 110, 800, 600), { left: 8, top: 8 });
  assert.deepEqual(clampCardMenu(100, 80, 200, 110, 800, 600), { left: 100, top: 80 });
});
