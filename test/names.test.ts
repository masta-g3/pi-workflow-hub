import assert from "node:assert/strict";
import { test } from "node:test";
import {
  APP_NAME,
  CLI_COMMAND,
  DASHBOARD_SESSION_NAME,
  PROJECT_ROOT_ENV,
  TICKET_SESSION_PREFIX,
  WORKFLOW_SESSION_ID_ENV,
  WORKFLOW_TICKET_ID_ENV,
  ticketSessionDisplayTitle,
  ticketTmuxSessionName,
} from "../src/core/names.js";

test("workflow names use wf-pi constants", () => {
  assert.equal(APP_NAME, "wf-pi-extension");
  assert.equal(CLI_COMMAND, "wf-pi");
  assert.equal(DASHBOARD_SESSION_NAME, "wf-pi");
  assert.equal(PROJECT_ROOT_ENV, "WF_PI_PROJECT_ROOT");
  assert.match(TICKET_SESSION_PREFIX, /^wf-pi-ticket-/);
  assert.equal(WORKFLOW_TICKET_ID_ENV, "WF_PI_TICKET_ID");
  assert.equal(WORKFLOW_SESSION_ID_ENV, "WF_PI_SESSION_ID");
});

test("workflow names do not leak Agent Hub product names", () => {
  const values = [APP_NAME, CLI_COMMAND, DASHBOARD_SESSION_NAME, PROJECT_ROOT_ENV, TICKET_SESSION_PREFIX, WORKFLOW_TICKET_ID_ENV, WORKFLOW_SESSION_ID_ENV];
  for (const value of values) {
    assert.doesNotMatch(value, /pi-agent-hub|pi-hub|PI_AGENT_HUB|AGENT_HUB/);
  }
});

test("ticket tmux session names use the full stable workflow session id", () => {
  const first = "0191f2c0-1234-4abc-9def-000000000001";
  const second = "0191f2c0-1234-4abc-9def-000000000002";

  assert.equal(ticketTmuxSessionName(first), `${TICKET_SESSION_PREFIX}${first}`);
  assert.equal(ticketTmuxSessionName(second), `${TICKET_SESSION_PREFIX}${second}`);
  assert.notEqual(ticketTmuxSessionName(first), ticketTmuxSessionName(second));
});

test("ticket tmux session names reject unsafe workflow session ids", () => {
  for (const sessionId of ["", ".", "..", "../x", "x/y", "x\\y", "x:y", " has-space", "tab\tid"]) {
    assert.throws(() => ticketTmuxSessionName(sessionId), /safe workflow session id/);
  }
});

test("ticket display titles include ticket id, agent, and description", () => {
  assert.equal(
    ticketSessionDisplayTitle({
      ticketId: "sess-001",
      agent: "worker",
      description: "Define ticket session registry and tmux naming conventions.",
    }),
    "sess-001 · worker · Define ticket session registry and tmux naming conventions.",
  );
});

test("ticket display titles omit blank optional parts and normalize control characters", () => {
  assert.equal(ticketSessionDisplayTitle({ ticketId: "sess-001", agent: " ", description: " " }), "sess-001");
  assert.equal(ticketSessionDisplayTitle({ ticketId: "sess-001", description: "Line one\nLine two\tDone" }), "sess-001 · Line one Line two Done");
});
