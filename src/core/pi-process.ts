export interface PiArgsOptions {
  extensionPath: string;
  sessionFile?: string;
}

export function buildPiArgs(options: PiArgsOptions): string[] {
  const args = ["--extension", options.extensionPath];
  if (options.sessionFile) args.push("--session", options.sessionFile);
  return args;
}

export function buildPiCommand(options: PiArgsOptions): { command: "pi"; args: string[] } {
  return { command: "pi", args: buildPiArgs(options) };
}
