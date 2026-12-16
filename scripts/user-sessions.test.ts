import test from "node:test";
import assert from "node:assert/strict";
import { sessionLifetimeSeconds, isActiveSession, canRevokeSession } from "../src/lib/user-session-policy";

test("session lifetime defaults to eight hours and accepts explicit hours", () => {
  assert.equal(sessionLifetimeSeconds(undefined), 28800);
  assert.equal(sessionLifetimeSeconds("2"), 7200);
  for (const value of ["", "0", "-1", "1.5", "abc", "999999"]) {
    assert.throws(() => sessionLifetimeSeconds(value));
  }
});

test("expiry boundary and ownership protect session revocation", () => {
  const now = new Date("2026-01-01T12:00:00Z");
  assert.equal(isActiveSession(now, now), false);
  assert.equal(isActiveSession(new Date(+now + 1), now), true);
  assert.equal(canRevokeSession("u1", "s1", { userId: "u1", id: "s1" }), false);
  assert.equal(canRevokeSession("u1", "s1", { userId: "u2", id: "s2" }), false);
  assert.equal(canRevokeSession("u1", "s1", { userId: "u1", id: "s2" }), true);
});
