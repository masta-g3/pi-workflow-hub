import { readdir, stat } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve } from "node:path";
import type { FeatureTicket } from "./features.js";
import { DEFAULT_FEATURES_PATH } from "./features.js";
import { assertSafeTicketId, ticketStateDir } from "./paths.js";

export type TicketArtifactKind = "features" | "active_plan" | "history" | "ticket_scratch" | "summary";
export type TicketArtifactSource = "features" | "plan_file" | "convention" | "ticket_scratch";

export interface TicketArtifactLink {
  kind: TicketArtifactKind;
  path: string;
  exists: boolean;
  source: TicketArtifactSource;
}

export interface TicketArtifactIssue {
  path: string;
  reason: "missing" | "unsupported";
  detail: string;
}

export interface TicketArtifactInventory {
  ticketId: string;
  current: TicketArtifactLink;
  links: TicketArtifactLink[];
  missing: TicketArtifactIssue[];
  unsupported: TicketArtifactIssue[];
}

export type TicketArtifactActionId = "open-plan" | "open-archive";

export interface TicketArtifactAction {
  id: TicketArtifactActionId;
  label: string;
  enabled: boolean;
  path?: string;
  disabledReason?: string;
}

const RESERVED_TICKET_ARTIFACT_NAMES = new Set(["heartbeat.json", "logs", "session.json", "session.lock"]);
const SUMMARY_ARTIFACT_NAMES = new Set(["summary.json", "summary.log", "summary.md"]);

export function resolveTicketArtifactActions(inventory: TicketArtifactInventory): TicketArtifactAction[] {
  return [resolveOpenPlanAction(inventory), resolveOpenArchiveAction(inventory)];
}

export async function readTicketArtifactInventory(
  projectRoot: string,
  ticket: Pick<FeatureTicket, "id" | "plan_file">,
): Promise<TicketArtifactInventory> {
  const ticketId = assertSafeTicketId(ticket.id);
  const links: TicketArtifactLink[] = [];
  const missing: TicketArtifactIssue[] = [];
  const unsupported: TicketArtifactIssue[] = [];
  const featuresLink: TicketArtifactLink = { kind: "features", path: DEFAULT_FEATURES_PATH, exists: true, source: "features" };
  let current = featuresLink;

  addLink(links, featuresLink);

  if (ticket.plan_file) {
    const planFilePath = resolveProjectPath(projectRoot, ticket.plan_file);
    const planFileKind = planFileArtifactKind(planFilePath);

    if (planFileKind) {
      const exists = await pathExists(projectRoot, planFilePath);
      const link: TicketArtifactLink = { kind: planFileKind, path: planFilePath, exists, source: "plan_file" };
      addLink(links, link);
      current = link;

      if (!exists) {
        missing.push({ path: planFilePath, reason: "missing", detail: `expected ${planFileKind} artifact is missing` });
      }
    } else {
      unsupported.push({
        path: planFilePath,
        reason: "unsupported",
        detail: "plan_file must be under agent-work/plans or agent-work/history",
      });
    }
  }

  const conventionalPlanPath = `agent-work/plans/${ticketId}.md`;
  if (await pathExists(projectRoot, conventionalPlanPath)) {
    addLink(links, { kind: "active_plan", path: conventionalPlanPath, exists: true, source: "convention" });
  }

  for (const path of await readMatchingHistoryPaths(projectRoot, ticketId)) {
    addLink(links, { kind: "history", path, exists: true, source: "convention" });
  }

  for (const link of await readTicketScratchLinks(projectRoot, ticketId)) {
    addLink(links, link);
  }

  return { ticketId, current, links, missing, unsupported };
}

function resolveOpenPlanAction(inventory: TicketArtifactInventory): TicketArtifactAction {
  const activePlans = inventory.links.filter((link) => link.kind === "active_plan");
  const safePlans = activePlans.filter((link) => isSafeActionPath(link.path));
  const target = preferredPlanFileLink(safePlans.filter((link) => link.exists));
  if (target) return { id: "open-plan", label: "open plan", enabled: true, path: target.path };

  return {
    id: "open-plan",
    label: "open plan",
    enabled: false,
    disabledReason: activePlanDisabledReason(activePlans, safePlans),
  };
}

function resolveOpenArchiveAction(inventory: TicketArtifactInventory): TicketArtifactAction {
  if (inventory.current.kind === "history" && inventory.current.exists && isSafeActionPath(inventory.current.path)) {
    return { id: "open-archive", label: "open archive", enabled: true, path: inventory.current.path };
  }

  const histories = inventory.links.filter((link) => link.kind === "history");
  const safeHistories = histories.filter((link) => isSafeActionPath(link.path));
  const target = newestHistoryLink(safeHistories.filter((link) => link.exists));
  if (target) return { id: "open-archive", label: "open archive", enabled: true, path: target.path };

  return {
    id: "open-archive",
    label: "open archive",
    enabled: false,
    disabledReason: archiveDisabledReason(histories, safeHistories),
  };
}

function activePlanDisabledReason(activePlans: TicketArtifactLink[], safePlans: TicketArtifactLink[]): string {
  if (activePlans.length === 0) return "no active plan linked";
  return safePlans.length === 0 ? "active plan path is unsupported" : "active plan file is missing";
}

function archiveDisabledReason(histories: TicketArtifactLink[], safeHistories: TicketArtifactLink[]): string {
  if (histories.length === 0) return "no archive linked";
  return safeHistories.length === 0 ? "archive path is unsupported" : "archive file is missing";
}

function preferredPlanFileLink(links: TicketArtifactLink[]): TicketArtifactLink | undefined {
  return links.find((link) => link.source === "plan_file") ?? links[0];
}

function newestHistoryLink(links: TicketArtifactLink[]): TicketArtifactLink | undefined {
  return [...links].sort((left, right) => right.path.localeCompare(left.path))[0];
}

function isSafeActionPath(path: string): boolean {
  if (isAbsolute(path) || path.includes("\\")) return false;
  const parts = path.split("/");
  return parts.length > 0 && parts.every((part) => part !== "" && part !== "." && part !== "..");
}

function addLink(links: TicketArtifactLink[], link: TicketArtifactLink): void {
  const existingIndex = links.findIndex((item) => item.kind === link.kind && item.path === link.path);
  if (existingIndex < 0) {
    links.push(link);
    return;
  }

  if (links[existingIndex]?.source !== "plan_file" && link.source === "plan_file") {
    links[existingIndex] = link;
  }
}

async function readMatchingHistoryPaths(projectRoot: string, ticketId: string): Promise<string[]> {
  const historyDir = "agent-work/history";
  const entries = await readDirectEntries(projectRoot, historyDir);

  return entries
    .filter((entry) => !entry.directory && ticketIdMatchesHistoryName(ticketId, entry.name))
    .map((entry) => `${historyDir}/${entry.name}`)
    .sort((left, right) => left.localeCompare(right));
}

async function readTicketScratchLinks(projectRoot: string, ticketId: string): Promise<TicketArtifactLink[]> {
  const ticketDirPath = ticketStateDir(projectRoot, ticketId);
  const ticketDir = relative(resolve(projectRoot), ticketDirPath).replaceAll("\\", "/");
  const entries = await readDirectEntries(projectRoot, ticketDir);

  return entries
    .filter((entry) => !RESERVED_TICKET_ARTIFACT_NAMES.has(entry.name))
    .flatMap((entry) => {
      const path = `${ticketDir}/${entry.name}`;
      const scratchLink: TicketArtifactLink = { kind: "ticket_scratch", path, exists: true, source: "ticket_scratch" };
      if (!entry.directory && SUMMARY_ARTIFACT_NAMES.has(entry.name)) {
        return [scratchLink, { kind: "summary", path, exists: true, source: "ticket_scratch" } satisfies TicketArtifactLink];
      }
      return [scratchLink];
    })
    .sort((left, right) => left.path.localeCompare(right.path) || left.kind.localeCompare(right.kind));
}

async function readDirectEntries(projectRoot: string, dir: string): Promise<Array<{ name: string; directory: boolean }>> {
  try {
    const entries = await readdir(resolveProjectPathAbsolute(projectRoot, dir), { withFileTypes: true });
    return entries.map((entry) => ({ name: entry.name, directory: entry.isDirectory() }));
  } catch (error) {
    if (isNotFoundError(error)) return [];
    throw new Error(`Unable to inspect ${dir}: ${errorMessage(error)}`);
  }
}

async function pathExists(projectRoot: string, path: string): Promise<boolean> {
  try {
    await stat(resolveProjectPathAbsolute(projectRoot, path));
    return true;
  } catch (error) {
    if (isNotFoundError(error)) return false;
    throw new Error(`Unable to inspect ${path}: ${errorMessage(error)}`);
  }
}

function resolveProjectPath(projectRoot: string, path: string): string {
  return relativeProjectPath(projectRoot, resolveProjectPathAbsolute(projectRoot, path));
}

function resolveProjectPathAbsolute(projectRoot: string, path: string): string {
  if (isAbsolute(path)) {
    throw new Error(`${path} must be relative to the project root`);
  }

  const root = resolve(projectRoot);
  const target = resolve(root, path);
  const projectRelative = relative(root, target);

  if (projectRelative.startsWith("..") || isAbsolute(projectRelative)) {
    throw new Error(`${path} resolves outside the project root`);
  }

  return target;
}

function relativeProjectPath(projectRoot: string, absolutePath: string): string {
  return relative(resolve(projectRoot), absolutePath).replaceAll("\\", "/");
}

function planFileArtifactKind(path: string): "active_plan" | "history" | undefined {
  if (isConventionPath(path, "plans")) return "active_plan";
  if (isConventionPath(path, "history")) return "history";
  return undefined;
}

function isConventionPath(path: string, dir: "plans" | "history"): boolean {
  const parts = path.split("/");
  return parts[0] === "agent-work" && parts[1] === dir && parts.length > 2;
}

function ticketIdMatchesHistoryName(ticketId: string, name: string): boolean {
  const base = basename(name);
  const escapedTicketId = ticketId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9])${escapedTicketId}($|[^A-Za-z0-9])`).test(base);
}

function isNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
