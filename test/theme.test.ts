import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp } from "node:fs/promises";
import { test } from "node:test";
import {
  dashboardStyles,
  dashboardThemeKey,
  darkTheme,
  lightTheme,
  loadActiveDashboardTheme,
  loadDashboardTheme,
  loadEffectiveDashboardTheme,
  plainStyles,
  stripAnsi,
  styleToken,
  themeFromPiTheme,
} from "../src/tui/theme.js";

test("plainStyles leaves dashboard text unchanged", () => {
  const styles = plainStyles();
  assert.equal(styles.accent("ACTIVE"), "ACTIVE");
  assert.equal(styles.statusLineBg(" footer "), " footer ");
});

test("dashboardStyles applies ANSI semantic theme tokens and resets", () => {
  const styles = dashboardStyles(darkTheme);

  assert.match(styles.accent("ACTIVE"), /^\u001b\[38;2;122;162;247mACTIVE\u001b\[39m$/);
  assert.match(styles.statusLineBg(" footer "), /^\u001b\[48;2;26;27;38m footer \u001b\[0m$/);
});

test("dashboardStyles applies dashboard surface backgrounds across nested resets", () => {
  const styles = dashboardStyles(darkTheme);

  assert.match(styles.surface?.(" body ") ?? "", /^\u001b\[48;2;7;11;16m body \u001b\[0m$/);
  assert.equal(stripAnsi(styles.surface?.(" body ") ?? ""), " body ");

  const nested = styles.surface?.(`${styles.card?.(` ${styles.accent("ACTIVE")} `)} tail`) ?? "";
  assert.match(nested, /\u001b\[48;2;15;23;34m \u001b\[38;2;122;162;247mACTIVE\u001b\[39m /);
  assert.match(nested, /\u001b\[0m\u001b\[48;2;7;11;16m tail/);
  assert.equal(stripAnsi(nested), " ACTIVE  tail");
});

test("styleToken leaves empty tokens and empty text unchanged", () => {
  assert.equal(styleToken({ ...darkTheme, text: "" }, "text", "copy"), "copy");
  assert.equal(styleToken(darkTheme, "accent", ""), "");
});

test("themeFromPiTheme resolves vars and leaves missing statusLineBg empty", () => {
  const theme = themeFromPiTheme({
    vars: { blue: "#00aaff", gray: 242, crust: "#dce0e8" },
    colors: { accent: "blue", success: "#00ff00", muted: "gray", statusLineBg: "crust" },
  });

  assert.equal(theme.accent, "#00aaff");
  assert.equal(theme.success, "#00ff00");
  assert.equal(theme.muted, 242);
  assert.equal(theme.statusLineBg, "#dce0e8");
  assert.equal(theme.error, darkTheme.error);

  const withoutStatusBg = themeFromPiTheme({ colors: { accent: "#00aaff", border: "#ccd0da" } });
  assert.equal(withoutStatusBg.statusLineBg, "");
});

test("loadDashboardTheme prefers project settings over global settings and supports built-ins", async () => {
  const root = await mkdtemp(join(tmpdir(), "wf-pi-theme-"));
  const project = join(root, "project");
  const agent = join(root, "agent");
  await mkdir(join(project, ".pi"), { recursive: true });
  await mkdir(agent, { recursive: true });
  await writeFile(join(project, ".pi", "settings.json"), JSON.stringify({ theme: "light" }), "utf8");
  await writeFile(join(agent, "settings.json"), JSON.stringify({ theme: "dark" }), "utf8");

  assert.equal((await loadDashboardTheme({ cwd: project, env: { PI_CODING_AGENT_DIR: agent } })).statusLineBg, lightTheme.statusLineBg);
});

test("loadDashboardTheme reads conventional local theme files", async () => {
  const root = await mkdtemp(join(tmpdir(), "wf-pi-theme-"));
  const project = join(root, "project");
  await mkdir(join(project, ".pi", "themes"), { recursive: true });
  await writeFile(join(project, ".pi", "settings.json"), JSON.stringify({ theme: "project-theme" }), "utf8");
  await writeFile(join(project, ".pi", "themes", "project-theme.json"), JSON.stringify({ colors: { accent: "#123456" } }), "utf8");

  assert.equal((await loadDashboardTheme({ cwd: project })).accent, "#123456");
});

test("loadActiveDashboardTheme overlays heartbeat tokens onto resolved active theme", async () => {
  const root = await mkdtemp(join(tmpdir(), "wf-pi-active-theme-"));
  const agent = join(root, "agent");
  await mkdir(join(agent, "themes"), { recursive: true });
  const sourcePath = join(agent, "themes", "active.json");
  await writeFile(sourcePath, JSON.stringify({ colors: { accent: "#123456", border: "#654321", statusLineBg: "#010203" } }), "utf8");

  const theme = await loadActiveDashboardTheme({ sourcePath, tokens: { accent: "#abcdef" } }, { env: { PI_CODING_AGENT_DIR: agent } });

  assert.equal(theme?.accent, "#abcdef");
  assert.equal(theme?.border, "#654321");
  assert.equal(theme?.statusLineBg, "#010203");
  assert.equal(stripAnsi(dashboardStyles(theme).accent("ACTIVE")), "ACTIVE");
});

test("loadEffectiveDashboardTheme prefers active heartbeat tokens before project settings", async () => {
  const project = await mkdtemp(join(tmpdir(), "wf-pi-effective-theme-"));
  await mkdir(join(project, ".pi"), { recursive: true });
  await writeFile(join(project, ".pi", "settings.json"), JSON.stringify({ theme: "light" }), "utf8");

  const theme = await loadEffectiveDashboardTheme({ tokens: { accent: "#123456", statusLineBg: "#010203" } }, { cwd: project });

  assert.equal(theme.accent, "#123456");
  assert.equal(theme.statusLineBg, "#010203");
  assert.notEqual(theme.accent, lightTheme.accent);
});

test("loadEffectiveDashboardTheme falls back through project and global settings", async () => {
  const root = await mkdtemp(join(tmpdir(), "wf-pi-effective-theme-fallback-"));
  const project = join(root, "project");
  const agent = join(root, "agent");
  await mkdir(join(project, ".pi"), { recursive: true });
  await mkdir(agent, { recursive: true });
  await writeFile(join(project, ".pi", "settings.json"), JSON.stringify({ theme: "light" }), "utf8");
  await writeFile(join(agent, "settings.json"), JSON.stringify({ theme: "dark" }), "utf8");

  assert.equal((await loadEffectiveDashboardTheme(undefined, { cwd: project, env: { PI_CODING_AGENT_DIR: agent } })).statusLineBg, lightTheme.statusLineBg);

  const projectWithoutSettings = join(root, "project-no-settings");
  await mkdir(join(projectWithoutSettings, ".pi"), { recursive: true });
  assert.equal((await loadEffectiveDashboardTheme(undefined, { cwd: projectWithoutSettings, env: { PI_CODING_AGENT_DIR: agent } })).statusLineBg, darkTheme.statusLineBg);
});

test("dashboardThemeKey is stable and changes when a theme token changes", () => {
  assert.equal(dashboardThemeKey({ ...darkTheme }), dashboardThemeKey({ ...darkTheme }));
  assert.notEqual(dashboardThemeKey(darkTheme), dashboardThemeKey({ ...darkTheme, accent: "#123456" }));
});
