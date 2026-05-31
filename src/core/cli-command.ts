import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function cliTuiCommand(input: { nodePath: string; cliPath: string }): string {
  return `${shellQuote(input.nodePath)} ${shellQuote(input.cliPath)} tui`;
}

export function extensionDashboardCommand(input: { nodePath: string; extensionUrl: string }): string {
  const extensionPath = fileURLToPath(input.extensionUrl);
  const cliPath = resolve(dirname(extensionPath), "..", "..", "cli.js");
  return cliTuiCommand({ nodePath: input.nodePath, cliPath });
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'"'"'`)}'`;
}
