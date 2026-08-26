import assert from "node:assert/strict";
import test from "node:test";
import type { SessionAuthContext } from "eve/context";
import {
  repairContextFromAuth,
  stampRepairContext,
  type RepairContext,
} from "./repair-context.ts";

const auth: SessionAuthContext = {
  attributes: { existing: "value" },
  authenticator: "github",
  principalId: "github:123",
  principalType: "user",
};

const context: RepairContext = {
  headBranch: "feature/fix-ci",
  headSha: "abcdef1",
  owner: "acme",
  pullRequestNumber: 42,
  repo: "widgets",
};

test("repair context survives session auth stamping", () => {
  const stamped = stampRepairContext(auth, context);
  assert.equal(stamped.attributes.existing, "value");
  assert.deepEqual(repairContextFromAuth(stamped), context);
});

test("unstamped or malformed auth has no repair context", () => {
  assert.equal(repairContextFromAuth(auth), null);
  assert.equal(repairContextFromAuth(null), null);
  assert.equal(
    repairContextFromAuth({
      ...auth,
      attributes: {
        ciHeadBranch: context.headBranch,
        ciHeadSha: context.headSha,
        ciPullRequestNumber: "not-a-number",
        ciRepositoryName: context.repo,
        ciRepositoryOwner: context.owner,
      },
    }),
    null
  );
});
