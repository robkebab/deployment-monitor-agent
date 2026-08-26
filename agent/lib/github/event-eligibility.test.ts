import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type {
  GitHubCheckSuiteEvent,
  GitHubRepositoryRef,
} from "eve/channels/github";
import {
  checkSuiteCandidate,
  currentPullRequestEligible,
} from "./event-eligibility.ts";

const repository: GitHubRepositoryRef = {
  fullName: "acme/widgets",
  id: 1,
  name: "widgets",
  owner: "acme",
  private: true,
};

const suite: GitHubCheckSuiteEvent = {
  action: "completed",
  app: { slug: "github-actions" },
  checkSuiteId: 10,
  conclusion: "failure",
  headSha: "abc123",
  pullRequests: [42],
  raw: {},
  status: "completed",
};

describe("checkSuiteCandidate", () => {
  test("accepts completed GitHub Actions failures in the configured organization", () => {
    assert.deepEqual(checkSuiteCandidate("acme", repository, suite), {
      eligible: true,
      reason: "eligible",
    });
  });

  test("rejects missing configuration and repositories outside the organization", () => {
    assert.equal(
      checkSuiteCandidate("", repository, suite).reason,
      "missing-organization"
    );
    assert.equal(
      checkSuiteCandidate("other", repository, suite).reason,
      "organization-mismatch"
    );
  });

  test("rejects non-failure, non-GitHub Actions, and unassociated events", () => {
    assert.equal(
      checkSuiteCandidate("acme", repository, {
        ...suite,
        action: "requested",
      }).reason,
      "not-completed"
    );
    assert.equal(
      checkSuiteCandidate("acme", repository, {
        ...suite,
        conclusion: "success",
      }).reason,
      "not-failure"
    );
    assert.equal(
      checkSuiteCandidate("acme", repository, {
        ...suite,
        app: { slug: "circleci-checks" },
      }).reason,
      "not-github-actions"
    );
    assert.equal(
      checkSuiteCandidate("acme", repository, {
        ...suite,
        pullRequests: [],
      }).reason,
      "missing-pull-request"
    );
  });
});

describe("currentPullRequestEligible", () => {
  test("accepts an open same-repository pull request at the failed head", () => {
    assert.deepEqual(
      currentPullRequestEligible(repository, suite, {
        headBranch: "feature/fix-ci",
        headRepoFullName: repository.fullName,
        headSha: suite.headSha ?? undefined,
        number: 42,
        state: "open",
      }),
      { eligible: true, reason: "eligible" }
    );
  });

  test("rejects closed, fork, and stale pull requests", () => {
    assert.equal(
      currentPullRequestEligible(repository, suite, {
        headBranch: "feature/fix-ci",
        headRepoFullName: repository.fullName,
        headSha: suite.headSha ?? undefined,
        number: 42,
        state: "closed",
      }).reason,
      "pull-request-closed"
    );
    assert.equal(
      currentPullRequestEligible(repository, suite, {
        headBranch: "feature/fix-ci",
        headRepoFullName: "contributor/widgets",
        headSha: suite.headSha ?? undefined,
        number: 42,
        state: "open",
      }).reason,
      "fork-pull-request"
    );
    assert.equal(
      currentPullRequestEligible(repository, suite, {
        headBranch: "feature/fix-ci",
        headRepoFullName: repository.fullName,
        headSha: "newer-sha",
        number: 42,
        state: "open",
      }).reason,
      "stale-head"
    );
    assert.equal(
      currentPullRequestEligible(
        repository,
        { ...suite, headSha: null },
        {
          headBranch: "feature/fix-ci",
          headRepoFullName: repository.fullName,
          headSha: undefined,
          number: 42,
          state: "open",
        }
      ).reason,
      "missing-head-sha"
    );
  });
});
