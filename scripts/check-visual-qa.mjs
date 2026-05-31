#!/usr/bin/env node
import { readFile, readdir } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import YAML from "yaml";

const ARTIFACT_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".ansi", ".txt"]);
const SAFE_TICKET_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

async function main() {
  const ticketId = process.argv[2];
  if (!ticketId) fail("usage: node scripts/check-visual-qa.mjs <ticket-id>");
  if (!SAFE_TICKET_ID.test(ticketId)) fail(`unsafe ticket id: ${ticketId}`);

  const projectRoot = process.cwd();
  await requireTicket(projectRoot, ticketId);

  const evidenceDir = join(projectRoot, "agent-work", "tickets", ticketId);
  const entries = await directFiles(evidenceDir);
  const artifacts = entries.filter(isVisualArtifact);

  const missing = missingArtifactGroups(artifacts);

  const notes = await readVisualNotes(evidenceDir);
  const notesIssues = validateNotes(notes);

  if (missing.length || notesIssues.length) {
    fail([`visual QA check failed for ${ticketId}:`, ...missing.map((item) => `missing ${item}`), ...notesIssues].join("\n"));
  }

  console.log(`visual QA check passed: ${ticketId}`);
}

async function requireTicket(projectRoot, ticketId) {
  const featuresPath = join(projectRoot, "agent-work", "features.yaml");
  let parsed;
  try {
    parsed = YAML.parse(await readFile(featuresPath, "utf8"));
  } catch (error) {
    throw new Error(`failed to read agent-work/features.yaml: ${error.message}`);
  }

  if (!Array.isArray(parsed)) throw new Error("agent-work/features.yaml must be a root-level list");
  if (!parsed.some((feature) => feature && typeof feature === "object" && feature.id === ticketId)) {
    throw new Error(`ticket not found in agent-work/features.yaml: ${ticketId}`);
  }
}

async function directFiles(dir) {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
  } catch (error) {
    if (error.code === "ENOENT") throw new Error(`missing visual evidence directory: agent-work/tickets/${basename(dir)}`);
    throw error;
  }
}

function isVisualArtifact(name) {
  if (name === "visual-notes.md") return false;
  return ARTIFACT_EXTENSIONS.has(extname(name).toLowerCase());
}

function missingArtifactGroups(artifacts) {
  const groups = [
    { label: "reference/target visual artifact", tokens: ["reference", "target"] },
    { label: "before/current visual artifact", tokens: ["before", "baseline", "current"] },
    { label: "after/result visual artifact", tokens: ["after", "result"] },
  ];
  const used = new Set();
  const missing = [];

  for (const group of groups) {
    const match = artifacts
      .filter((artifact) => !used.has(artifact) && artifactMatches(artifact, group.tokens))
      .sort((a, b) => matchingGroupCount(a, groups) - matchingGroupCount(b, groups))[0];
    if (match) used.add(match);
    else missing.push(group.label);
  }

  return missing;
}

function artifactMatches(artifact, tokens) {
  const lower = artifact.toLowerCase();
  return tokens.some((token) => lower.includes(token));
}

function matchingGroupCount(artifact, groups) {
  return groups.filter((group) => artifactMatches(artifact, group.tokens)).length;
}

async function readVisualNotes(evidenceDir) {
  try {
    return await readFile(join(evidenceDir, "visual-notes.md"), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function validateNotes(notes) {
  if (notes === null) return ["missing visual-notes.md"];
  const lines = notes
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => !line.startsWith("#"))
    .filter((line) => line.length >= 20);
  const groups = [
    { label: "reference/target", tokens: ["reference", "target"] },
    { label: "before/current", tokens: ["before", "baseline", "current"] },
    { label: "after/result", tokens: ["after", "result"] },
    { label: "comparison", tokens: ["comparison", "compared", "remaining difference", "visual comparison"] },
  ];
  const used = new Set();
  const missing = [];

  for (const group of groups) {
    const index = lines.findIndex((line, candidate) => !used.has(candidate) && artifactMatches(line, group.tokens));
    if (index >= 0) used.add(index);
    else missing.push(group.label);
  }

  if (missing.length > 0) return [`visual-notes.md must mention ${missing.join(", ")} on distinct substantive lines`];
  return [];
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

main().catch((error) => fail(error.message));
