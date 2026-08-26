import type {
  GitHubCheckSuiteEvent,
  GitHubRepositoryRef,
} from "eve/channels/github";

export interface PullRequestSnapshot {
  headBranch: string | undefined;
  headRepoFullName: string | undefined;
  headSha: string | undefined;
  number: number;
  state: string | undefined;
}

export type EligibilityReason =
  | "eligible"
  | "missing-organization"
  | "organization-mismatch"
  | "not-completed"
  | "not-failure"
  | "not-github-actions"
  | "missing-pull-request"
  | "pull-request-closed"
  | "fork-pull-request"
  | "missing-head-sha"
  | "stale-head";

export interface EligibilityResult {
  eligible: boolean;
  reason: EligibilityReason;
}

const result = (
  eligible: boolean,
  reason: EligibilityReason
): EligibilityResult => ({ eligible, reason });

export function checkSuiteCandidate(
  organization: string,
  repository: GitHubRepositoryRef,
  suite: GitHubCheckSuiteEvent
): EligibilityResult {
  if (organization.length === 0) {
    return result(false, "missing-organization");
  }
  if (repository.owner.toLowerCase() !== organization.toLowerCase()) {
    return result(false, "organization-mismatch");
  }
  if (suite.action !== "completed") {
    return result(false, "not-completed");
  }
  if (suite.conclusion !== "failure") {
    return result(false, "not-failure");
  }
  if (suite.app.slug !== "github-actions") {
    return result(false, "not-github-actions");
  }
  if (suite.pullRequests.length === 0) {
    return result(false, "missing-pull-request");
  }
  return result(true, "eligible");
}

export function currentPullRequestEligible(
  repository: GitHubRepositoryRef,
  suite: GitHubCheckSuiteEvent,
  pullRequest: PullRequestSnapshot
): EligibilityResult {
  if (pullRequest.state !== "open") {
    return result(false, "pull-request-closed");
  }
  if (pullRequest.headRepoFullName !== repository.fullName) {
    return result(false, "fork-pull-request");
  }
  if (!suite.headSha || !pullRequest.headSha) {
    return result(false, "missing-head-sha");
  }
  if (suite.headSha !== pullRequest.headSha) {
    return result(false, "stale-head");
  }
  return result(true, "eligible");
}
