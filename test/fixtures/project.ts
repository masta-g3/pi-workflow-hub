import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  createWorkflowSessionRecord,
  saveTicketSessionRegistry,
  writeWorkflowHeartbeat,
  type WorkflowHeartbeat,
  type WorkflowSessionMcpSnapshot,
  type WorkflowSessionRecord,
  type WorkflowSessionSkillsSnapshot,
  type WorkflowSessionStatus,
} from "../../src/core/registry.js";
import { setProjectMcpServers } from "../../src/mcp/config.js";
import { setProjectSkills } from "../../src/skills/attach.js";
import { fixtureTicketIds, workflowFeaturesYaml } from "./features.js";

export interface WorkflowProjectFixture {
  projectRoot: string;
  tickets: typeof fixtureTicketIds;
  cleanup(): Promise<void>;
}

export async function createWorkflowProjectFixture(): Promise<WorkflowProjectFixture> {
  const projectRoot = await mkdtemp(join(tmpdir(), "wf-pi-fixture-"));
  await mkdir(join(projectRoot, "agent-work"), { recursive: true });
  await writeFile(join(projectRoot, "agent-work", "features.yaml"), workflowFeaturesYaml, "utf8");
  return {
    projectRoot,
    tickets: fixtureTicketIds,
    cleanup: () => rm(projectRoot, { recursive: true, force: true }),
  };
}

export async function writePlan(projectRoot: string, ticketId: string, content = `# ${ticketId} plan\n`): Promise<string> {
  const path = join(projectRoot, "agent-work", "plans", `${ticketId}.md`);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, "utf8");
  return `agent-work/plans/${ticketId}.md`;
}

export async function writeHistory(projectRoot: string, relativePath: string, content = "# Outcome\nCompleted fixture work\n"): Promise<string> {
  const path = join(projectRoot, relativePath);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, "utf8");
  return relativePath;
}

export async function writeTicketSummary(projectRoot: string, ticketId: string, markdown: string): Promise<string> {
  const path = join(projectRoot, "agent-work", "tickets", ticketId, "summary.md");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, markdown, "utf8");
  return `agent-work/tickets/${ticketId}/summary.md`;
}

export interface WriteSessionOptions {
  sessionId?: string;
  now?: number;
  status?: WorkflowSessionStatus;
  model?: string;
  skills?: WorkflowSessionSkillsSnapshot;
  mcp?: WorkflowSessionMcpSnapshot;
}

export async function writeSession(projectRoot: string, ticketId: string, options: WriteSessionOptions = {}): Promise<WorkflowSessionRecord> {
  const now = options.now ?? 1_000;
  const record = createWorkflowSessionRecord({
    ticketId,
    projectCwd: projectRoot,
    sessionId: options.sessionId ?? `fixture-${ticketId}`,
    now,
    skills: options.skills,
    mcp: options.mcp,
  });
  const session: WorkflowSessionRecord = {
    ...record,
    status: options.status ?? "running",
    updatedAt: now,
    ...(options.model ? { model: options.model } : {}),
  };
  await saveTicketSessionRegistry(projectRoot, ticketId, { version: 1, session });
  return session;
}

export async function writeHeartbeat(
  projectRoot: string,
  ticketId: string,
  session: Pick<WorkflowSessionRecord, "id">,
  overrides: Partial<WorkflowHeartbeat> = {},
): Promise<WorkflowHeartbeat> {
  const heartbeat: WorkflowHeartbeat = {
    version: 1,
    workflowSessionId: session.id,
    ticketId,
    projectCwd: projectRoot,
    state: "waiting",
    stateSince: 1_500,
    updatedAt: 2_000,
    ...overrides,
  };
  await writeWorkflowHeartbeat(projectRoot, ticketId, heartbeat);
  return heartbeat;
}

export async function writeEnabledSkills(projectRoot: string, names: string[]): Promise<void> {
  const root = join(projectRoot, ".fixture-skills");
  await mkdir(root, { recursive: true });
  await Promise.all(
    names.map(async (name) => {
      const sourcePath = join(root, name);
      await mkdir(sourcePath, { recursive: true });
      await writeFile(join(sourcePath, "SKILL.md"), `---\nname: ${name}\n---\n`, "utf8");
    }),
  );
  await setProjectSkills(
    projectRoot,
    names.map((name) => ({ name, sourcePath: join(root, name), enabled: true })),
  );
}

export async function writeEnabledMcp(projectRoot: string, names: string[]): Promise<void> {
  await setProjectMcpServers(projectRoot, names);
}
