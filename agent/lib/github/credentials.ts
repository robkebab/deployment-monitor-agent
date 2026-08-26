import { connectGitHubCredentials } from "@vercel/connect/eve";
import type { GitHubChannelCredentials } from "eve/channels/github";
import { GITHUB_CONNECTOR } from "../config.ts";

export const githubCredentials = connectGitHubCredentials(GITHUB_CONNECTOR);

export async function mintInstallationToken(
  credentials: GitHubChannelCredentials = githubCredentials
): Promise<string> {
  const token = credentials.installationToken;
  if (token === undefined) {
    throw new Error("The GitHub connector exposes no installation token.");
  }
  return typeof token === "function" ? await token() : token;
}
