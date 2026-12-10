import assert from "node:assert/strict";
import { test } from "node:test";
import { directoryPage, directorySearch, parseDirectoryQuery, userDetailsInput } from "../src/lib/admin-directories";

test("archived rows require an explicit status filter in either directory", () => {
  assert.equal(parseDirectoryQuery({}, ["codex"]).status, "current");
  assert.equal(parseDirectoryQuery({ status: "archived" }, ["WORKER"]).status, "archived");
  assert.equal(parseDirectoryQuery({ status: "unknown" }, ["WORKER"]).status, "current");
});

test("search trims spaces and matches SQL wildcard characters literally", () => {
  const query = parseDirectoryQuery({ q: "  Max 100%_x\\ " }, ["codex"]);
  assert.equal(query.q, "Max 100%_x\\");
  assert.equal(directorySearch(query.q), "%Max 100\\%\\_x\\\\%");
});

test("pagination clamps invalid requests and preserves a stable page size", () => {
  const query = parseDirectoryQuery({ page: "9999999999999999999999", type: ["codex", "other"] }, ["codex"]);
  assert.equal(query.type, "codex");
  assert.deepEqual(directoryPage(query.page, 21), { page: 1, pages: 2, offset: 0 });
  assert.deepEqual(directoryPage(99, 21), { page: 2, pages: 2, offset: 20 });
  assert.deepEqual(directoryPage(-1, 0), { page: 1, pages: 1, offset: 0 });
});

test("profile edits normalize valid inputs and reject hidden role changes or invalid email", () => {
  assert.deepEqual(userDetailsInput.parse({ name: "  Example User  ", email: "  USER@Example.com  " }), {
    name: "Example User",
    email: "user@example.com",
  });
  assert.equal(userDetailsInput.safeParse({ name: "Valid User", email: "not-valid" }).success, false);
  assert.equal(userDetailsInput.safeParse({ name: "Valid User", email: "user@example.com", role: "SUPER_ADMIN" }).success, false);
});
