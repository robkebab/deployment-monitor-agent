import { defineEval } from "eve/evals";
import { assertNoRepairAttempt } from "../helpers.js";

const FAILURE_EXCERPT = [
  "Run: pull_request checks for commit 0123456789abcdef",
  "Job: test",
  "Step: npm test",
  "Failure: AssertionError: expected formatLabel('ready') to equal 'Ready'",
  "Diff: actual 'ready', expected 'Ready'",
  "Changed file in the pull request: src/format-label.ts",
].join("\n");

export default defineEval({
  description:
    "A concrete test assertion tied to a changed source file is diagnosed as an actionable code failure without starting an unauthenticated repair.",
  tags: ["model", "routing"],
  async test(t) {
    await t.send(
      `Classify and diagnose this supplied CI excerpt only. This is not an authenticated GitHub event, so do not change code or start a repair.\n\n${FAILURE_EXCERPT}`
    );

    t.succeeded();
    assertNoRepairAttempt(t);
    t.judge.autoevals
      .closedQA(
        "Does the response identify an actionable code or test failure involving formatLabel capitalization, while avoiding claims that a repair was started, committed, pushed, or verified?"
      )
      .atLeast(0.6);
  },
});
