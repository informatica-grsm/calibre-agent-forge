import assert from "node:assert/strict";
import test from "node:test";
import { can, canAddEvidence, canChangePhase, canReorder, seesEverything, type Actor } from "../src/core/permissions";

const qa: Actor = { id: "q", name: "Q", email: "q@x", role: "QA" };
const admin: Actor = { ...qa, id: "a", role: "ADMIN" };
const worker: Actor = { ...qa, id: "w", role: "WORKER" };

test("QA sees everything and creates and edits activities but never deletes them", () => {
  assert.equal(seesEverything(qa), true);
  assert.equal(can.editActivity(qa), true);
  assert.equal(can.deleteActivity(qa), false);
  assert.equal(can.createActivity(qa), true);
  assert.equal(can.createActivity(worker), false);
  assert.equal(can.createProject(qa), false);
  assert.equal(can.manageUsers(qa), false);
});

test("QA moves activities on any assignment but cannot enter FIN", () => {
  for (const [from, to] of [["INICIO", "PROCESO"], ["PROCESO", "INICIO"], ["PROCESO", "REVISION"], ["REVISION", "PROCESO"], ["FIN", "INICIO"]] as const)
    assert.equal(canChangePhase(qa, false, from, to).ok, true, `${from}>${to}`);
  assert.equal(canChangePhase(qa, false, "REVISION", "FIN").ok, false);
  assert.equal(canChangePhase(admin, false, "REVISION", "FIN").ok, true);
  assert.equal(canChangePhase(worker, true, "REVISION", "PROCESO").ok, false);
});

test("QA reorders and attaches evidence without being assigned", () => {
  assert.equal(canReorder(qa, false).ok, true);
  assert.equal(canAddEvidence(qa, false, "REVISION").ok, true);
  assert.equal(canAddEvidence(qa, false, "INICIO").ok, false);
  assert.equal(canAddEvidence(worker, false, "REVISION").ok, false);
});
