import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readFeaturesFile } from "../core/features.js";

export default function workflowDashboardExtension(pi: ExtensionAPI) {
  pi.registerCommand("wf", {
    description: "Open the workflow dashboard for agent-work/features.yaml",
    handler: async (_args, ctx) => {
      const featuresPath = join(ctx.cwd, "agent-work", "features.yaml");
      const features = await readFeaturesFile(featuresPath);
      const pending = features.filter((feature) => feature.status === "pending").length;
      const active = features.filter((feature) => feature.status === "in_progress").length;

      ctx.ui.notify(
        `Workflow dashboard scaffold loaded: ${features.length} ticket(s), ${active} active, ${pending} pending.`,
        "info",
      );
    },
  });
}
