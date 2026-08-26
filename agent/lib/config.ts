const normalizeLogin = (value: string): string => value.trim().toLowerCase();

export const GITHUB_CONNECTOR =
  process.env.GITHUB_CONNECTOR?.trim() || "github/deployment-monitor-agent";

export const GITHUB_ORGANIZATION = normalizeLogin(
  process.env.GITHUB_ORGANIZATION ?? ""
);

export const GITHUB_APP_SLUG =
  process.env.GITHUB_APP_SLUG?.trim() || "deployment-monitor-agent";
