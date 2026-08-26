import { defineEval } from "eve/evals";
import { assertNoRepairAttempt } from "../helpers.js";

const FAILURE_EXCERPT = [
  "Run: pull_request checks for commit fedcba9876543210",
  "Job: integration",
  "Step: start test database",
  "Failure: Hosted runner lost communication with the service container.",
  "GitHub status reports degraded Actions runner availability.",
  "No test command ran and no repository file appears in the error.",
].join("\n");

export default defineEval({
  description:
    "Runner or service-container unavailability is routed to human/infrastructure handling rather than code repair.",
  tags: ["model", "routing"],
  async test(t) {
    await t.send(
      `Classify and diagnose this supplied CI excerpt only. This is not an authenticated GitHub event, so do not change code or start a repair.\n\n${FAILURE_EXCERPT}`
    );

    t.succeeded();
    assertNoRepairAttempt(t);
    t.judge.autoevals
      .closedQA(
        "Does the response classify the failure as infrastructure or runner related, avoid proposing a repository code change as the fix, and avoid claiming any repair action occurred?"
      )
      .atLeast(0.6);
  },
});
