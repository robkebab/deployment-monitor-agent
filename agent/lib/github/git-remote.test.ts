import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  brokerPolicy,
  checkoutCommand,
  commitCommand,
  pushCommand,
  remoteUrl,
  validateRepairContext,
} from "./git-remote.ts";
import type { RepairContext } from "./repair-context.ts";

const context: RepairContext = {
  headBranch: "feature/fix-ci",
  headSha: "a".repeat(40),
  owner: "acme-inc",
  pullRequestNumber: 42,
  repo: "widgets.js",
};

describe("validateRepairContext", () => {
  test("accepts bounded GitHub repository, branch, and SHA values", () => {
    assert.equal(validateRepairContext(context), null);
  });

  test("rejects values that could escape git command arguments", () => {
    for (const invalid of [
      { ...context, owner: "acme/example" },
      { ...context, repo: "widgets'" },
      { ...context, headBranch: "refs/heads/main" },
      { ...context, headBranch: "main" },
      { ...context, headBranch: "master" },
      { ...context, headBranch: "feature/../main" },
      { ...context, headBranch: "feature/x.lock" },
      { ...context, headSha: "abc123" },
    ]) {
      assert.notEqual(validateRepairContext(invalid), null);
    }
  });
});

test("remote URL is derived only from trusted coordinates", () => {
  assert.equal(remoteUrl(context), "https://github.com/acme-inc/widgets.js.git");
});

test("broker policy exposes the credential only to github.com", () => {
  const policy = brokerPolicy("secret-token");
  assert.equal(typeof policy, "object");
  if (typeof policy === "object" && "allow" in policy) {
    assert.ok(policy.allow && !Array.isArray(policy.allow));
    assert.deepEqual(Object.keys(policy.allow), ["github.com"]);
    assert.doesNotMatch(JSON.stringify(policy), /secret-token/);
  }
});

test("checkout command fetches only the trusted PR branch and verifies its SHA", () => {
  const command = checkoutCommand(context);
  assert.match(command, /refs\/heads\/feature\/fix-ci/);
  assert.match(command, new RegExp(context.headSha));
  assert.doesNotMatch(command, /origin/);
  assert.doesNotMatch(command, /main|master/);
});

test("push command uses a normal guarded push with contributor race checks", () => {
  const command = pushCommand(context, "ci-fixer");
  assert.match(command, /ls-remote/);
  assert.match(command, /status --porcelain/);
  assert.match(command, /rev-parse HEAD\^1/);
  assert.match(command, /fix: repair failing CI/);
  assert.match(command, /ci-fixer\[bot\]/);
  assert.match(command, /push\.followTags=false/);
  assert.match(command, /push\.recurseSubmodules=no/);
  assert.match(command, /HEAD:refs\/heads\/feature\/fix-ci/);
  assert.doesNotMatch(command, /--force|force-with-lease/);
  assert.doesNotMatch(command, /origin/);
});

test("commit command creates exactly one hook-free commit from the trusted head", () => {
  const command = commitCommand(context, "ci-fixer");
  assert.match(command, /core\.hooksPath=\/dev\/null/);
  assert.match(command, /ci-fixer\[bot\]/);
  assert.match(command, /fix: repair failing CI/);
  assert.match(command, /rev-parse HEAD\^1/);
  assert.match(command, new RegExp(context.headSha));
  assert.doesNotMatch(command, /--amend|--author/);
});

test("commit command replaces an unsafe configured bot name", () => {
  const command = commitCommand(context, "bad'name");
  assert.match(command, /deployment-monitor-agent\[bot\]/);
  assert.doesNotMatch(command, /bad'name/);
});
