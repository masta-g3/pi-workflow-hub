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
}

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
  };
}

export function dashboardStyles(): DashboardStyles {
  return plainStyles();
}
