export interface PiArgsOptions {
  extensionPath: string;
}

export function buildPiArgs(options: PiArgsOptions): string[] {
  return ["--extension", options.extensionPath];
}

export function buildPiCommand(options: PiArgsOptions): { command: "pi"; args: string[] } {
  return { command: "pi", args: buildPiArgs(options) };
}
