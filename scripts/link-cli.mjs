import { chmod, writeFile } from "node:fs/promises";

const wrapper = `#!/usr/bin/env node
import { main, reportCliError } from "./src/cli.js";
await main().catch(reportCliError);
`;
await writeFile(new URL("../dist/cli.js", import.meta.url), wrapper, "utf8");
await chmod(new URL("../dist/cli.js", import.meta.url), 0o755);
