import { chmod, writeFile } from "node:fs/promises";

const wrapper = `#!/usr/bin/env node\nimport \"./src/cli.js\";\n`;
await writeFile(new URL("../dist/cli.js", import.meta.url), wrapper, "utf8");
await chmod(new URL("../dist/cli.js", import.meta.url), 0o755);
