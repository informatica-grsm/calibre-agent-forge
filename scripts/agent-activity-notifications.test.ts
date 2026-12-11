import assert from "node:assert/strict";
import test from "node:test";
import { hasProgressChanged, shouldNotifyAgentActivity } from "../src/lib/agent-activity-notifications";

test("notifies the owner when their MCP agent starts, reports progress, or submits", () => {
  for (const type of ["activity.claim", "activity.progress", "activity.submit"]) {
    assert.equal(shouldNotifyAgentActivity({ type, actorUserId: "owner", agentName: "Codex" }, "owner"), true);
  }
});

test("does not mistake human actions or another owner for my agent", () => {
  assert.equal(shouldNotifyAgentActivity({ type: "activity.claim", actorUserId: "owner", agentName: null }, "owner"), false);
  assert.equal(shouldNotifyAgentActivity({ type: "activity.claim", actorUserId: "other", agentName: "Codex" }, "owner"), false);
  assert.equal(shouldNotifyAgentActivity({ type: "activity.approve", actorUserId: "owner", agentName: null }, "owner"), false);
});

test("emits progress updates only when the percentage or note changes", () => {
  const previous = { progress: 20, note: "Investigating" };

  assert.equal(hasProgressChanged(previous, { progress: 20, note: "Investigating" }), false);
  assert.equal(hasProgressChanged(previous, { progress: 35, note: "Investigating" }), true);
  assert.equal(hasProgressChanged(previous, { progress: 20, note: "Found the cause" }), true);
  assert.equal(hasProgressChanged(previous, {}), false);
});
