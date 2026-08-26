import type { SandboxNetworkPolicy } from "eve/sandbox";
import type { RepairContext } from "./repair-context.ts";

const BRANCH_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._/-]*[A-Za-z0-9])?$/;
const REPOSITORY_PART_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/;
const SHA_PATTERN = /^[0-9a-f]{40}$/;

export const REPO_DIR = "/workspace/repo";

export function validateRepairContext(context: RepairContext): string | null {
  if (
    !REPOSITORY_PART_PATTERN.test(context.owner) ||
    !REPOSITORY_PART_PATTERN.test(context.repo)
  ) {
    return "The trusted repository coordinates are invalid.";
  }
  if (
    !BRANCH_PATTERN.test(context.headBranch) ||
    context.headBranch.includes("..") ||
    context.headBranch.includes("//") ||
    context.headBranch.includes("@{") ||
    context.headBranch.endsWith(".lock") ||
    context.headBranch.startsWith("refs/") ||
    context.headBranch === "HEAD"
  ) {
    return "The trusted pull request branch is invalid.";
  }
  if (!SHA_PATTERN.test(context.headSha)) {
    return "The trusted pull request head SHA is invalid.";
  }
  return null;
}

export function remoteUrl(context: RepairContext): string {
  return `https://github.com/${context.owner}/${context.repo}.git`;
}

export function brokerPolicy(installationToken: string): SandboxNetworkPolicy {
  const authorization = `Basic ${Buffer.from(
    `x-access-token:${installationToken}`
  ).toString("base64")}`;
  return {
    allow: {
      "github.com": [
        { transform: [{ headers: { Authorization: authorization } }] },
      ],
    },
  };
}

const gitEnvironment =
  "GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0";

export function checkoutCommand(context: RepairContext): string {
  const url = remoteUrl(context);
  return [
    "set -eu",
    `test ! -e '${REPO_DIR}'`,
    `mkdir -p '${REPO_DIR}'`,
    `${gitEnvironment} git -C '${REPO_DIR}' init`,
    `${gitEnvironment} git -c core.hooksPath=/dev/null -C '${REPO_DIR}' fetch --depth=50 --no-tags '${url}' 'refs/heads/${context.headBranch}'`,
    `actual=$(${gitEnvironment} git -C '${REPO_DIR}' rev-parse FETCH_HEAD)`,
    `test "$actual" = '${context.headSha}'`,
    `${gitEnvironment} git -c core.hooksPath=/dev/null -C '${REPO_DIR}' checkout -B '${context.headBranch}' '${context.headSha}'`,
  ].join(" && ");
}

export function pushCommand(context: RepairContext): string {
  const url = remoteUrl(context);
  const branchRef = `refs/heads/${context.headBranch}`;
  const safeGit =
    `${gitEnvironment} git -c core.hooksPath=/dev/null -c core.fsmonitor=false ` +
    "-c push.followTags=false -c push.recurseSubmodules=no";
  return [
    "set -eu",
    `test -d '${REPO_DIR}/.git'`,
    `test "$(${safeGit} -C '${REPO_DIR}' symbolic-ref --short HEAD)" = '${context.headBranch}'`,
    `test -z "$(${safeGit} -C '${REPO_DIR}' status --porcelain)"`,
    `local_head=$(${safeGit} -C '${REPO_DIR}' rev-parse HEAD)`,
    `test "$local_head" != '${context.headSha}'`,
    `${safeGit} -C '${REPO_DIR}' merge-base --is-ancestor '${context.headSha}' "$local_head"`,
    `test -z "$(${safeGit} -C '${REPO_DIR}' config --local --get-regexp '^url\\..*\\.insteadof$' || true)"`,
    `remote_head=$(${safeGit} ls-remote --exit-code '${url}' '${branchRef}' | cut -f1)`,
    `test "$remote_head" = '${context.headSha}'`,
    `${safeGit} -C '${REPO_DIR}' push '${url}' 'HEAD:${branchRef}'`,
    "printf '%s\\n' \"$local_head\"",
  ].join(" && ");
}
