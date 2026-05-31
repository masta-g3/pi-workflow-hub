import { readFile } from "node:fs/promises";
import { parse } from "yaml";

export type FeatureStatus = "pending" | "in_progress" | "done" | "abandoned" | "superseded";

export interface FeatureTicket {
  id: string;
  status: FeatureStatus;
  description: string;
  priority: number;
  depends_on: string[];
  created_at?: string | null;
  completed_at?: string | null;
  epic?: string;
  plan_file?: string;
  references?: string[];
}

export function parseFeaturesYaml(source: string): FeatureTicket[] {
  const value = parse(source) ?? [];
  if (!Array.isArray(value)) {
    throw new Error("agent-work/features.yaml must be a root-level sequence");
  }

  return value as FeatureTicket[];
}

export async function readFeaturesFile(path: string): Promise<FeatureTicket[]> {
  return parseFeaturesYaml(await readFile(path, "utf8"));
}
