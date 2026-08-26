import type { SessionAuthContext } from "eve/context";

const HEAD_BRANCH_ATTRIBUTE = "ciHeadBranch";
const HEAD_SHA_ATTRIBUTE = "ciHeadSha";
const OWNER_ATTRIBUTE = "ciRepositoryOwner";
const PULL_REQUEST_ATTRIBUTE = "ciPullRequestNumber";
const REPO_ATTRIBUTE = "ciRepositoryName";

export interface RepairContext {
  headBranch: string;
  headSha: string;
  owner: string;
  pullRequestNumber: number;
  repo: string;
}

export function stampRepairContext(
  auth: SessionAuthContext,
  context: RepairContext
): SessionAuthContext {
  return {
    ...auth,
    attributes: {
      ...auth.attributes,
      [HEAD_BRANCH_ATTRIBUTE]: context.headBranch,
      [HEAD_SHA_ATTRIBUTE]: context.headSha,
      [OWNER_ATTRIBUTE]: context.owner,
      [PULL_REQUEST_ATTRIBUTE]: String(context.pullRequestNumber),
      [REPO_ATTRIBUTE]: context.repo,
    },
  };
}

export function repairContextFromAuth(
  auth: SessionAuthContext | null
): RepairContext | null {
  const headBranch = auth?.attributes[HEAD_BRANCH_ATTRIBUTE];
  const headSha = auth?.attributes[HEAD_SHA_ATTRIBUTE];
  const owner = auth?.attributes[OWNER_ATTRIBUTE];
  const pullRequestNumber = auth?.attributes[PULL_REQUEST_ATTRIBUTE];
  const repo = auth?.attributes[REPO_ATTRIBUTE];
  if (
    typeof headBranch !== "string" ||
    typeof headSha !== "string" ||
    typeof owner !== "string" ||
    typeof pullRequestNumber !== "string" ||
    typeof repo !== "string"
  ) {
    return null;
  }
  const parsedPullRequestNumber = Number(pullRequestNumber);
  if (!Number.isSafeInteger(parsedPullRequestNumber) || parsedPullRequestNumber < 1) {
    return null;
  }
  return {
    headBranch,
    headSha,
    owner,
    pullRequestNumber: parsedPullRequestNumber,
    repo,
  };
}
