import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { cliTuiCommand, extensionDashboardCommand } from "../src/core/cli-command.js";

test("dashboard tui command uses current node and CLI file", () => {
  const command = cliTuiCommand({ nodePath: "/opt/node bin/node", cliPath: "/pkg/wf-pi/dist/cli's.js" });

  assert.equal(command, "'/opt/node bin/node' '/pkg/wf-pi/dist/cli'\"'\"'s.js' tui");
  assert.doesNotMatch(command, /^wf-pi tui/);
  assert.doesNotMatch(command, /pi-agent-hub|pi-hub|PI_AGENT_HUB|AGENT_HUB/);
});

test("extension dashboard command derives the packaged CLI from extension URL", () => {
  const command = extensionDashboardCommand({
    nodePath: "/opt/node bin/node",
    extensionUrl: pathToFileURL("/pkg/wf pi/dist/src/extension/index.js").href,
  });

  assert.equal(command, "'/opt/node bin/node' '/pkg/wf pi/dist/cli.js' tui");
  assert.doesNotMatch(command, /^wf-pi tui/);
  assert.doesNotMatch(command, /pi-agent-hub|pi-hub|PI_AGENT_HUB|AGENT_HUB/);
});
