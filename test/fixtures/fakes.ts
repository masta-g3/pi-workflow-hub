import type { CommandResult, TmuxExec } from "../../src/core/tmux.js";

export interface CapturedCall {
  command: string;
  args: string[];
}

export function fakeTmux(handler: (call: CapturedCall) => CommandResult | Promise<CommandResult>): TmuxExec & { calls: CapturedCall[] } {
  const calls: CapturedCall[] = [];
  return {
    calls,
    async exec(command, args) {
      const call = { command, args };
      calls.push(call);
      return handler(call);
    },
  };
}

export function successfulTmux(): TmuxExec & { calls: CapturedCall[] } {
  return fakeTmux(() => ({ stdout: "", stderr: "" }));
}
