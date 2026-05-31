import { constants } from "node:fs";
import { access, cp, lstat, mkdir, readlink, rm, symlink } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { readJson, writeJsonAtomic } from "../core/atomic-json.js";
import { projectSkillsDir, projectSkillsStatePath } from "../core/paths.js";

const SAFE_SKILL_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export interface ProjectSkillsState {
  version: 1;
  attached: SkillAttachment[];
}

export interface SkillAttachment {
  name: string;
  source: "path";
  sourcePath: string;
  materializedPath: string;
}

export interface AttachSkillOptions {
  projectRoot: string;
  sourcePath: string;
  name?: string;
  preferSymlink?: boolean;
}

export interface ProjectSkillSelection {
  name: string;
  sourcePath: string;
  enabled: boolean;
}

export interface ProjectSkillsSummary {
  statePath: string;
  names: string[];
  count: number;
  loaded: boolean;
}

export async function loadProjectSkillsState(projectRoot: string): Promise<ProjectSkillsState> {
  const path = projectSkillsStatePath(projectRoot);
  try {
    return parseProjectSkillsState(await readJson<unknown>(path), path);
  } catch (error) {
    if (isErrno(error, "ENOENT")) return { version: 1, attached: [] };
    if (error instanceof SyntaxError) throw new Error(`${path} contains invalid JSON: ${error.message}`);
    throw error;
  }
}

export async function readProjectSkillsSummary(projectRoot: string): Promise<ProjectSkillsSummary> {
  const state = await loadProjectSkillsState(projectRoot);
  return skillsSummary(projectRoot, state);
}

export function skillsSummary(projectRoot: string, state: ProjectSkillsState): ProjectSkillsSummary {
  const names = sortedSkillNames(state);
  return { statePath: projectSkillsStatePath(projectRoot), names, count: names.length, loaded: true };
}

export function emptyProjectSkillsSummary(projectRoot: string): ProjectSkillsSummary {
  return { statePath: projectSkillsStatePath(projectRoot), names: [], count: 0, loaded: true };
}

export function sortedSkillNames(state: ProjectSkillsState): string[] {
  return state.attached.map((skill) => skill.name).sort((left, right) => left.localeCompare(right));
}

export async function attachSkill(options: AttachSkillOptions): Promise<SkillAttachment> {
  const name = assertSafeSkillName(options.name ?? basename(options.sourcePath));
  const attachment = await materializeSkill(options.projectRoot, name, options.sourcePath, options.preferSymlink ?? true);
  const state = await loadProjectSkillsState(options.projectRoot);
  const attached = state.attached.filter((item) => item.name !== attachment.name);
  attached.push(attachment);
  const next = { version: 1, attached: sortAttachments(attached) } satisfies ProjectSkillsState;
  await writeJsonAtomic(projectSkillsStatePath(options.projectRoot), next);
  return attachment;
}

export async function setProjectSkills(projectRoot: string, skills: ProjectSkillSelection[]): Promise<ProjectSkillsState> {
  const state = await loadProjectSkillsState(projectRoot);
  const disabled = new Set(skills.filter((skill) => !skill.enabled).map((skill) => assertSafeSkillName(skill.name)));
  const attached = state.attached.filter((attachment) => !disabled.has(attachment.name));

  for (const skill of skills) {
    const name = assertSafeSkillName(skill.name);
    if (!skill.enabled) continue;

    const sourcePath = resolve(skill.sourcePath);
    const index = attached.findIndex((item) => item.name === name);
    const existing = index === -1 ? undefined : attached[index];
    let attachment: SkillAttachment;

    if (existing && resolve(existing.sourcePath) === sourcePath) {
      await assertManagedMaterialization(projectRoot, existing);
      attachment = existing;
    } else {
      if (existing) {
        await assertManagedMaterialization(projectRoot, existing);
        await rm(existing.materializedPath, { recursive: true, force: false });
      }
      attachment = await materializeSkill(projectRoot, name, sourcePath, true);
    }

    if (index !== -1) attached.splice(index, 1);
    attached.push(attachment);
  }

  for (const attachment of state.attached) {
    if (!disabled.has(attachment.name)) continue;
    await assertManagedMaterialization(projectRoot, attachment);
    await rm(attachment.materializedPath, { recursive: true, force: false });
  }

  const next = { version: 1, attached: sortAttachments(attached) } satisfies ProjectSkillsState;
  await writeJsonAtomic(projectSkillsStatePath(projectRoot), next);
  return next;
}

export async function detachSkill(projectRoot: string, name: string): Promise<boolean> {
  const safeName = assertSafeSkillName(name);
  const state = await loadProjectSkillsState(projectRoot);
  const attachment = state.attached.find((item) => item.name === safeName);
  if (!attachment) return false;

  await assertManagedMaterialization(projectRoot, attachment);
  await rm(attachment.materializedPath, { recursive: true, force: false });
  await writeJsonAtomic(projectSkillsStatePath(projectRoot), {
    version: 1,
    attached: state.attached.filter((item) => item.name !== safeName),
  });
  return true;
}

function parseProjectSkillsState(value: unknown, path: string): ProjectSkillsState {
  if (!isRecord(value)) throw new Error(`${path} must be an object`);
  assertKnownKeys(value, new Set(["version", "attached"]), path);
  if (value.version !== 1) throw new Error(`${path}.version must be 1`);
  if (!Array.isArray(value.attached)) throw new Error(`${path}.attached must be an array`);
  const seen = new Set<string>();
  for (let index = 0; index < value.attached.length; index += 1) {
    const item = value.attached[index];
    const itemPath = `${path}.attached[${index}]`;
    if (!isRecord(item)) throw new Error(`${itemPath} must be an object`);
    assertKnownKeys(item, new Set(["name", "source", "sourcePath", "materializedPath"]), itemPath);
    const name = requiredString(item.name, itemPath, "name");
    assertSafeSkillName(name);
    if (seen.has(name)) throw new Error(`${itemPath}.name duplicates ${name}`);
    seen.add(name);
    if (item.source !== "path") throw new Error(`${itemPath}.source must be path`);
    requiredString(item.sourcePath, itemPath, "sourcePath");
    requiredString(item.materializedPath, itemPath, "materializedPath");
  }
  return value as unknown as ProjectSkillsState;
}

async function materializeSkill(projectRoot: string, name: string, inputPath: string, preferSymlink: boolean): Promise<SkillAttachment> {
  const sourcePath = resolve(inputPath);
  await access(join(sourcePath, "SKILL.md"), constants.R_OK);
  const materializedPath = join(projectSkillsDir(projectRoot), name);
  const attachment: SkillAttachment = { name, source: "path", sourcePath, materializedPath };

  await mkdir(projectSkillsDir(projectRoot), { recursive: true });
  if (preferSymlink) {
    try {
      await symlink(sourcePath, materializedPath, "dir");
    } catch (error) {
      if (isErrno(error, "EEXIST")) throw error;
      await cp(sourcePath, materializedPath, { recursive: true });
    }
  } else {
    await cp(sourcePath, materializedPath, { recursive: true });
  }
  return attachment;
}

async function assertManagedMaterialization(projectRoot: string, attachment: SkillAttachment): Promise<void> {
  const expectedPath = join(projectSkillsDir(projectRoot), attachment.name);
  if (resolve(attachment.materializedPath) !== resolve(expectedPath)) {
    throw new Error(`Refusing to detach unmanaged skill path: ${attachment.materializedPath}`);
  }
  const stat = await lstat(attachment.materializedPath);
  if (!stat.isSymbolicLink()) return;
  const target = await readlink(attachment.materializedPath);
  if (resolve(target) !== resolve(attachment.sourcePath)) {
    throw new Error(`Refusing to detach unmanaged skill path: ${attachment.materializedPath}`);
  }
}

function sortAttachments(attached: SkillAttachment[]): SkillAttachment[] {
  return [...attached].sort((left, right) => left.name.localeCompare(right.name));
}

function assertSafeSkillName(name: string): string {
  if (!SAFE_SKILL_NAME.test(name)) throw new Error(`Expected a safe skill name: ${JSON.stringify(name)}`);
  return name;
}

function assertKnownKeys(value: Record<string, unknown>, allowed: ReadonlySet<string>, path: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new Error(`${path}.${key} is not supported`);
  }
}

function requiredString(value: unknown, path: string, field: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${path}.${field} must be a non-empty string`);
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isErrno(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}
