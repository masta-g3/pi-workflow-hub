import assert from "node:assert/strict";
import { test } from "node:test";
import { cliTuiCommand } from "../src/core/cli-command.js";

test("dashboard tui command uses current node and CLI file", () => {
  const command = cliTuiCommand({ nodePath: "/opt/node bin/node", cliPath: "/pkg/wf-pi/dist/cli's.js" });

  assert.equal(command, "'/opt/node bin/node' '/pkg/wf-pi/dist/cli'\"'\"'s.js' tui");
  assert.doesNotMatch(command, /^wf-pi tui/);
});
