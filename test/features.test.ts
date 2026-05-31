import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFeaturesYaml } from "../src/core/features.js";

test("parses an empty feature backlog", () => {
  assert.deepEqual(parseFeaturesYaml("[]\n"), []);
});

test("parses canonical feature rows", () => {
  const features = parseFeaturesYaml(`
- id: wf-001
  status: pending
  description: Build dashboard shell
  priority: 1
  depends_on: []
`);

  assert.equal(features[0]?.id, "wf-001");
  assert.equal(features[0]?.status, "pending");
});

test("rejects non-sequence feature files", () => {
  assert.throws(() => parseFeaturesYaml("id: wf-001\n"), /root-level sequence/);
});
