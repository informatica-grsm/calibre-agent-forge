import assert from "node:assert/strict";
import test from "node:test";
import { countEvidenceByFilter, filterEvidenceByType, groupEvidenceByRun } from "../src/lib/evidence-list";

const evidence = [
  { id: "image", type: "image", runId: "run-current" },
  { id: "file", type: "file", runId: "run-old" },
  { id: "log", type: "log", runId: "run-old" },
  { id: "test", type: "test", runId: null },
  { id: "link", type: "link", runId: "run-current" },
  { id: "pr", type: "pr", runId: "run-old" },
  { id: "text", type: "text", runId: "run-old" },
];

test("counts and filters evidence by the requested kind", () => {
  assert.deepEqual(countEvidenceByFilter(evidence), {
    all: 7,
    images: 1,
    files: 1,
    texts: 3,
    links: 2,
  });
  assert.deepEqual(filterEvidenceByType(evidence, "texts").map((item) => item.id), ["log", "test", "text"]);
  assert.deepEqual(filterEvidenceByType(evidence, "links").map((item) => item.id), ["link", "pr"]);
});

test("groups the current run first and keeps evidence without a run", () => {
  assert.deepEqual(
    groupEvidenceByRun(evidence, "run-current").map((group) => ({
      runId: group.runId,
      current: group.current,
      ids: group.items.map((item) => item.id),
    })),
    [
      { runId: "run-current", current: true, ids: ["image", "link"] },
      { runId: "run-old", current: false, ids: ["file", "log", "pr", "text"] },
      { runId: null, current: false, ids: ["test"] },
    ],
  );
});
