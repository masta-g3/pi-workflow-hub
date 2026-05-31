#!/usr/bin/env node
import { join } from "node:path";
import { readFeaturesFile } from "./core/features.js";

const cwd = process.cwd();
const featuresPath = join(cwd, "agent-work", "features.yaml");
const features = await readFeaturesFile(featuresPath);

console.log(`wf-pi-extension: ${features.length} ticket(s) in ${featuresPath}`);
console.log("Dashboard TUI will be implemented in the first feature epic.");
