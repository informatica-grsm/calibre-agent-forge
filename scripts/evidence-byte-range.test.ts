import assert from "node:assert/strict";
import test from "node:test";
import { parseByteRange } from "../src/core/evidence-byte-range";

test("parses explicit and open-ended byte ranges", () => {
  assert.deepEqual(parseByteRange("bytes=10-19", 100), { kind: "range", start: 10, end: 19 });
  assert.deepEqual(parseByteRange("bytes=80-", 100), { kind: "range", start: 80, end: 99 });
});

test("parses suffix ranges and clamps the end to the stored file size", () => {
  assert.deepEqual(parseByteRange("bytes=-10", 100), { kind: "range", start: 90, end: 99 });
  assert.deepEqual(parseByteRange("bytes=-500", 100), { kind: "range", start: 0, end: 99 });
  assert.deepEqual(parseByteRange("bytes=90-500", 100), { kind: "range", start: 90, end: 99 });
});

test("distinguishes absent, unsupported, and unsatisfiable range requests", () => {
  assert.deepEqual(parseByteRange(null, 100), { kind: "none" });
  assert.deepEqual(parseByteRange("items=0-1", 100), { kind: "none" });
  assert.deepEqual(parseByteRange("bytes=1-2,4-5", 100), { kind: "none" });
  assert.deepEqual(parseByteRange("bytes=100-", 100), { kind: "unsatisfiable" });
  assert.deepEqual(parseByteRange("bytes=-0", 100), { kind: "unsatisfiable" });
  assert.deepEqual(parseByteRange("bytes=0-0", 0), { kind: "unsatisfiable" });
});
