import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_NAME, CLI_COMMAND, DASHBOARD_SESSION_NAME, PROJECT_ROOT_ENV, TICKET_SESSION_PREFIX } from "../src/core/names.js";

test("workflow names use wf-pi constants", () => {
  assert.equal(APP_NAME, "wf-pi-extension");
  assert.equal(CLI_COMMAND, "wf-pi");
  assert.equal(DASHBOARD_SESSION_NAME, "wf-pi");
  assert.equal(PROJECT_ROOT_ENV, "WF_PI_PROJECT_ROOT");
  assert.match(TICKET_SESSION_PREFIX, /^wf-pi-ticket-/);
});

test("workflow names do not leak Agent Hub product names", () => {
  const values = [APP_NAME, CLI_COMMAND, DASHBOARD_SESSION_NAME, PROJECT_ROOT_ENV, TICKET_SESSION_PREFIX];
  for (const value of values) {
    assert.doesNotMatch(value, /pi-agent-hub|pi-hub|PI_AGENT_HUB/);
  }
});
