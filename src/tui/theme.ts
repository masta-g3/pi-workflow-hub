import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import type { WorkflowActiveThemeSnapshot } from "../core/registry.js";

export type DashboardThemeToken = "accent" | "success" | "warning" | "error" | "muted" | "dim" | "text" | "border" | "statusLineBg";

export const DASHBOARD_THEME_TOKENS: readonly DashboardThemeToken[] = ["accent", "success", "warning", "error", "muted", "dim", "text", "border", "statusLineBg"];

export type DashboardTheme = Record<DashboardThemeToken, string | number>;

export interface DashboardStyles {
  accent(text: string): string;
  success(text: string): string;
  warning(text: string): string;
  error(text: string): string;
  muted(text: string): string;
  dim(text: string): string;
  text(text: string): string;
  border(text: string): string;
  statusLineBg(text: string): string;
  surface?(text: string): string;
  pane?(text: string): string;
  card?(text: string): string;
  selected?(text: string): string;
  selectedBorder?(text: string): string;
  nodeFill?(text: string): string;
}

interface PiSettings {
  theme?: string;
  themes?: string[];
}

interface PiThemeFile {
  name?: string;
  vars?: Record<string, string | number>;
  colors?: Record<string, string | number>;
}

interface ThemeScope {
  baseDir: string;
  themeDir: string;
  settings: PiSettings;
}

const RESET = "\u001b[0m";
const FOREGROUND_RESET = "\u001b[39m";

export const darkTheme: DashboardTheme = {
  accent: "#7aa2f7",
  success: "#9ece6a",
  warning: "#e0af68",
  error: "#f7768e",
  muted: 244,
  dim: 240,
  text: "",
  border: 240,
  statusLineBg: "#1a1b26",
};

export const lightTheme: DashboardTheme = {
  accent: "#5a8080",
  success: "#588458",
  warning: "#9a7326",
  error: "#aa5555",
  muted: "#6c6c6c",
  dim: "#767676",
  text: "",
  border: "#547da7",
  statusLineBg: "#dce0e8",
};

export const SPACING = { gutter: 2, sectionGap: 1, cardGap: 1 } as const;

const darkSurfaces = {
  appBg: "#070b10",
  paneBg: "#0b1118",
  cardBg: "#0f1722",
  selectedBg: "#10233a",
  selectedBorder: "#3b82f6",
  nodeFill: "#193a24",
};

const identity = (text: string): string => text;

export function plainStyles(): DashboardStyles {
  return {
    accent: identity,
    success: identity,
    warning: identity,
    error: identity,
    muted: identity,
    dim: identity,
    text: identity,
    border: identity,
    statusLineBg: identity,
    surface: identity,
    pane: identity,
    card: identity,
    selected: identity,
    selectedBorder: identity,
    nodeFill: identity,
  };
}

export function dashboardStyles(theme: DashboardTheme = darkTheme): DashboardStyles {
  return {
    accent: (text) => styleToken(theme, "accent", text),
    success: (text) => styleToken(theme, "success", text),
    warning: (text) => styleToken(theme, "warning", text),
    error: (text) => styleToken(theme, "error", text),
    muted: (text) => styleToken(theme, "muted", text),
    dim: (text) => styleToken(theme, "dim", text),
    text: (text) => styleToken(theme, "text", text),
    border: (text) => styleToken(theme, "border", text),
    statusLineBg: (text) => styleBackground(theme.statusLineBg, text),
    surface: (text) => styleBackground(darkSurfaces.appBg, text),
    pane: (text) => styleBackground(darkSurfaces.paneBg, text),
    card: (text) => styleBackground(darkSurfaces.cardBg, text),
    selected: (text) => styleBackground(darkSurfaces.selectedBg, text),
    selectedBorder: (text) => styleColor(darkSurfaces.selectedBorder, text),
    nodeFill: (text) => styleBackground(darkSurfaces.nodeFill, text),
  };
}

export function styleToken(theme: DashboardTheme, token: DashboardThemeToken, text: string): string {
  const value = theme[token];
  if (value === "" || text === "") return text;
  const code = ansi(value, false);
  return code ? `${code}${text}${FOREGROUND_RESET}` : text;
}

export function stripAnsi(text: string): string {
  return text.replace(/\u001b\[[0-9;]*m/g, "");
}

export async function loadDashboardTheme(options: { cwd?: string; env?: Record<string, string | undefined> } = {}): Promise<DashboardTheme> {
  const scopes = await themeScopes(options.cwd, options.env ?? process.env);
  const name = scopes.find((scope) => scope.settings.theme)?.settings.theme;
  return (await loadNamedTheme(name, scopes)) ?? darkTheme;
}

export async function loadActiveDashboardTheme(
  activeTheme: WorkflowActiveThemeSnapshot | undefined,
  options: { cwd?: string; env?: Record<string, string | undefined> } = {},
): Promise<DashboardTheme | undefined> {
  if (!activeTheme) return undefined;

  let resolved: DashboardTheme | undefined;
  if (activeTheme.sourcePath) {
    const theme = await readThemeJson(activeTheme.sourcePath);
    if (theme) resolved = themeFromPiTheme(theme);
  }

  if (!resolved && activeTheme.name && activeTheme.name !== "<in-memory>") {
    const scopes = await themeScopes(options.cwd, options.env ?? process.env);
    resolved = await loadNamedTheme(activeTheme.name, scopes);
  }

  if (activeTheme.tokens && Object.keys(activeTheme.tokens).length > 0) return { ...(resolved ?? darkTheme), ...activeTheme.tokens };
  return resolved;
}

export async function loadEffectiveDashboardTheme(
  activeTheme: WorkflowActiveThemeSnapshot | undefined,
  options: { cwd?: string; env?: Record<string, string | undefined> } = {},
): Promise<DashboardTheme> {
  return (await loadActiveDashboardTheme(activeTheme, options)) ?? (await loadDashboardTheme(options));
}

export function dashboardThemeKey(theme: DashboardTheme): string {
  return JSON.stringify(DASHBOARD_THEME_TOKENS.map((token) => [token, theme[token]]));
}

export function themeFromPiTheme(theme: PiThemeFile): DashboardTheme {
  const vars = theme.vars ?? {};
  const colors = theme.colors ?? {};
  const resolveToken = (token: DashboardThemeToken): string | number => {
    const value = colors[token];
    if (typeof value === "string" && value in vars) return vars[value] ?? darkTheme[token];
    return value ?? darkTheme[token];
  };
  const resolveOptionalToken = (token: DashboardThemeToken): string | number => {
    const value = colors[token];
    if (typeof value === "string" && value in vars) return vars[value] ?? "";
    return value ?? "";
  };
  return {
    accent: resolveToken("accent"),
    success: resolveToken("success"),
    warning: resolveToken("warning"),
    error: resolveToken("error"),
    muted: resolveToken("muted"),
    dim: resolveToken("dim"),
    text: resolveToken("text"),
    border: resolveToken("border"),
    statusLineBg: resolveOptionalToken("statusLineBg"),
  };
}

async function themeScopes(cwd: string | undefined, env: Record<string, string | undefined>): Promise<ThemeScope[]> {
  const scopes: ThemeScope[] = [];
  if (cwd) {
    const baseDir = join(resolve(cwd), ".pi");
    scopes.push({ baseDir, themeDir: join(baseDir, "themes"), settings: await readSettings(join(baseDir, "settings.json")) });
  }

  const baseDir = env.PI_CODING_AGENT_DIR ? resolve(env.PI_CODING_AGENT_DIR) : join(homedir(), ".pi", "agent");
  scopes.push({ baseDir, themeDir: join(baseDir, "themes"), settings: await readSettings(join(baseDir, "settings.json")) });
  return scopes;
}

async function readSettings(path: string): Promise<PiSettings> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as PiSettings;
  } catch (error) {
    if (isNotFound(error)) return {};
    throw error;
  }
}

async function loadNamedTheme(name: string | undefined, scopes: ThemeScope[]): Promise<DashboardTheme | undefined> {
  if (name === "light") return lightTheme;
  if (name === "dark") return darkTheme;
  if (!name) return undefined;

  for (const scope of scopes) {
    for (const candidate of themeCandidates(scope, name)) {
      const theme = await readThemeJson(candidate);
      if (theme && (theme.name === name || candidate.endsWith(`${name}.json`))) return themeFromPiTheme(theme);
    }
  }
  return undefined;
}

function themeCandidates(scope: ThemeScope, name: string): string[] {
  const configured = (scope.settings.themes ?? []).map((path) => resolveSettingsPath(path, scope.baseDir));
  return [...configured.flatMap((path) => path.endsWith(".json") ? [path] : [join(path, `${name}.json`)]), join(scope.themeDir, `${name}.json`)];
}

async function readThemeJson(path: string): Promise<PiThemeFile | undefined> {
  try {
    if (path.endsWith("*.json")) return undefined;
    return JSON.parse(await readFile(path, "utf8")) as PiThemeFile;
  } catch (error) {
    if (isNotFound(error)) return undefined;
    throw error;
  }
}

function resolveSettingsPath(path: string, baseDir: string): string {
  return isAbsolute(path) ? path : resolve(baseDir, path);
}

function styleBackground(value: string | number, text: string): string {
  if (value === "" || text === "") return text;
  const background = ansi(value, true);
  if (!background) return text;
  return `${background}${text.replaceAll(RESET, `${RESET}${background}`)}${RESET}`;
}

function styleColor(value: string | number, text: string): string {
  if (value === "" || text === "") return text;
  const color = ansi(value, false);
  return color ? `${color}${text}${FOREGROUND_RESET}` : text;
}

function ansi(value: string | number, background: boolean): string {
  const target = background ? 48 : 38;
  if (typeof value === "number") return `\u001b[${target};5;${value}m`;
  const hex = value.trim().replace(/^#/, "");
  const match = /^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) return "";
  const [, r, g, b] = match;
  return `\u001b[${target};2;${Number.parseInt(r, 16)};${Number.parseInt(g, 16)};${Number.parseInt(b, 16)}m`;
}

function isNotFound(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
