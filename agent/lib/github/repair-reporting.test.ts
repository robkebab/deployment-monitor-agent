import assert from "node:assert/strict";
import test from "node:test";
import {
  commentsContainMarker,
  repairStartComment,
  repairStartMarker,
} from "./repair-reporting.ts";
import type { RepairContext } from "./repair-context.ts";

const context: RepairContext = {
  headBranch: "feature/fix-ci",
  headSha: "a".repeat(40),
  owner: "acme",
  pullRequestNumber: 42,
  repo: "widgets",
};

test("repair progress marker is deterministic for the failed head", () => {
  assert.equal(repairStartMarker(context), repairStartMarker(context));
  assert.match(repairStartMarker(context), new RegExp(context.headSha));
});

test("repair progress comment is concise and identifies the single attempt", () => {
  const comment = repairStartComment(context, {
    diagnosis: `  Type mismatch\n in the deployment parser.\u0000  `,
    failingStep: "npm run typecheck",
  });
  assert.match(comment, /Automated CI repair starting/);
  assert.match(comment, /single automated repair attempt/);
  assert.match(comment, /npm run typecheck/);
  assert.match(comment, /Type mismatch in the deployment parser/);
  assert.doesNotMatch(comment, /\u0000/);
});

test("existing hidden marker suppresses a duplicate progress comment", () => {
  const marker = repairStartMarker(context);
  assert.equal(commentsContainMarker([{ body: `before\n${marker}` }], marker), true);
  assert.equal(commentsContainMarker([{ body: "another comment" }], marker), false);
});
