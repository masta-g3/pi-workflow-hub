import { access, readdir } from "node:fs/promises";
import { join } from "node:path";
import { effectiveSkillPoolDirs } from "../core/config.js";

export interface SkillCatalogEntry {
  name: string;
  path: string;
}

export async function listSkillPool(env: Record<string, string | undefined> = process.env): Promise<SkillCatalogEntry[]> {
  const seen = new Set<string>();
  const skills: SkillCatalogEntry[] = [];

  for (const pool of await effectiveSkillPoolDirs(env)) {
    for (const skill of await listPoolDir(pool)) {
      if (seen.has(skill.name)) continue;
      seen.add(skill.name);
      skills.push(skill);
    }
  }

  return skills.sort((left, right) => left.name.localeCompare(right.name));
}

async function listPoolDir(pool: string): Promise<SkillCatalogEntry[]> {
  try {
    const entries = await readdir(pool, { withFileTypes: true });
    const skills = await Promise.all(
      entries
        .filter((entry) => entry.isDirectory())
        .map(async (entry) => {
          const path = join(pool, entry.name);
          return (await hasSkillFile(path)) ? { name: entry.name, path } : undefined;
        }),
    );
    return skills.filter((skill): skill is SkillCatalogEntry => skill !== undefined);
  } catch (error) {
    if (isErrno(error, "ENOENT")) return [];
    throw error;
  }
}

async function hasSkillFile(path: string): Promise<boolean> {
  try {
    await access(join(path, "SKILL.md"));
    return true;
  } catch (error) {
    if (isErrno(error, "ENOENT")) return false;
    throw error;
  }
}

function isErrno(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}
