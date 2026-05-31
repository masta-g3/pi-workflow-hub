import { readFile } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import type { TicketArtifactInventory, TicketArtifactKind, TicketArtifactLink } from "./artifacts.js";

export type TicketOutcomeSection = "outcome" | "completed" | "deferred";

export interface TicketOutcomeSummary {
  ticketId: string;
  artifactPath: string;
  artifactKind: TicketArtifactKind;
  parsed: boolean;
  message: string;
  sections: Record<TicketOutcomeSection, string[]>;
}

export interface ParseTicketOutcomeInput {
  ticketId: string;
  artifactPath: string;
  artifactKind: TicketArtifactKind;
  source: string;
}

export interface ReadTicketOutcomeInput {
  projectRoot: string;
  ticketId: string;
  inventory: TicketArtifactInventory;
}

const OUTCOME_SECTIONS: TicketOutcomeSection[] = ["outcome", "completed", "deferred"];

export function parseTicketOutcomeMarkdown(input: ParseTicketOutcomeInput): TicketOutcomeSummary {
  const sections = emptySections();
  let current: { section: TicketOutcomeSection; level: number } | undefined;
  let inFence = false;

  for (const rawLine of input.source.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (isFence(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const heading = parseHeading(trimmed);
    if (heading) {
      const section = headingSection(heading.title);
      if (section) {
        current = { section, level: heading.level };
      } else if (current && heading.level <= current.level) {
        current = undefined;
      }
      continue;
    }

    if (!current || !trimmed) continue;
    const content = cleanOutcomeLine(trimmed);
    if (content) sections[current.section].push(content);
  }

  const parsed = OUTCOME_SECTIONS.some((section) => sections[section].length > 0);
  return {
    ticketId: input.ticketId,
    artifactPath: input.artifactPath,
    artifactKind: input.artifactKind,
    parsed,
    message: parsed ? outcomeParsedMessage(input.artifactKind) : "No outcome headings found",
    sections,
  };
}

export async function readTicketOutcomeSummary(input: ReadTicketOutcomeInput): Promise<TicketOutcomeSummary> {
  const source = selectOutcomeSource(input.inventory);
  if (!source) {
    return emptySummary(input.ticketId, input.inventory.current.path, input.inventory.current.kind, "no archive or summary artifact linked");
  }

  const absolutePath = resolveProjectPath(input.projectRoot, source.path);
  if (!source.exists) return emptySummary(input.ticketId, source.path, source.kind, `${artifactLabel(source.kind)} file is missing`);

  try {
    return parseTicketOutcomeMarkdown({
      ticketId: input.ticketId,
      artifactPath: source.path,
      artifactKind: source.kind,
      source: await readFile(absolutePath, "utf8"),
    });
  } catch (error) {
    if (isNotFoundError(error)) return emptySummary(input.ticketId, source.path, source.kind, `${artifactLabel(source.kind)} file is missing`);
    return emptySummary(input.ticketId, source.path, source.kind, `unable to read ${source.path}: ${errorMessage(error)}`);
  }
}

function selectOutcomeSource(inventory: TicketArtifactInventory): TicketArtifactLink | undefined {
  if (inventory.current.kind === "history" && inventory.current.exists) return inventory.current;

  const history = [...inventory.links]
    .filter((link) => link.kind === "history" && link.exists)
    .sort((left, right) => right.path.localeCompare(left.path))[0];
  if (history) return history;
  if (inventory.current.kind === "history") return inventory.current;

  return inventory.links.find((link) => link.kind === "summary" && link.exists);
}

function emptySummary(ticketId: string, artifactPath: string, artifactKind: TicketArtifactKind, message: string): TicketOutcomeSummary {
  return { ticketId, artifactPath, artifactKind, parsed: false, message, sections: emptySections() };
}

function emptySections(): Record<TicketOutcomeSection, string[]> {
  return { outcome: [], completed: [], deferred: [] };
}

function parseHeading(line: string): { level: number; title: string } | undefined {
  const match = /^(#{1,3})\s+(.+?)\s*#*$/.exec(line);
  if (!match?.[1] || !match[2]) return undefined;
  return { level: match[1].length, title: match[2] };
}

function headingSection(title: string): TicketOutcomeSection | undefined {
  const normalized = normalizeHeading(title);
  if (normalized === "outcome" || normalized === "summary") return "outcome";
  if (normalized === "completed" || normalized === "tests" || normalized === "testing" || normalized === "validation") return "completed";
  if (normalized.startsWith("implemented")) return "completed";
  if (normalized === "deferred" || normalized === "scope intentionally deferred" || normalized === "blockers risks or follow up needed") return "deferred";
  if (normalized.startsWith("follow up")) return "deferred";
  return undefined;
}

function normalizeHeading(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[-–—]/g, " ")
    .replace(/[`*_:[\]()]/g, "")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanOutcomeLine(value: string): string {
  return value
    .replace(/^>\s*/, "")
    .replace(/^[-*+]\s+\[[ xX]\]\s+/, "")
    .replace(/^[-*+]\s+/, "")
    .replace(/^\d+[.)]\s+/, "")
    .trim();
}

function isFence(value: string): boolean {
  return value.startsWith("```") || value.startsWith("~~~");
}

function outcomeParsedMessage(kind: TicketArtifactKind): string {
  if (kind === "history") return "archived history parsed";
  if (kind === "summary") return "summary parsed";
  return `${artifactLabel(kind)} parsed`;
}

function artifactLabel(kind: TicketArtifactKind): string {
  return kind.replaceAll("_", " ");
}

function resolveProjectPath(projectRoot: string, path: string): string {
  if (isAbsolute(path)) throw new Error(`${path} must be relative to the project root`);
  const root = resolve(projectRoot);
  const target = resolve(root, path);
  const projectRelative = relative(root, target);
  if (projectRelative.startsWith("..") || isAbsolute(projectRelative)) throw new Error(`${path} resolves outside the project root`);
  return target;
}

function isNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
