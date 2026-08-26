import { defineTool } from "eve/tools";
import { z } from "zod";
import { GITHUB_APP_SLUG } from "../../../lib/config.ts";
import { mintInstallationToken } from "../../../lib/github/credentials.ts";
import {
  brokerPolicy,
  pushCommand,
  validateRepairContext,
} from "../../../lib/github/git-remote.ts";
import { repairContextFromAuth } from "../../../lib/github/repair-context.ts";
import { registerRepairLineage } from "../../../lib/github/repair-lineage.ts";

export default defineTool({
  description:
    "Push the committed repair from /workspace/repo to the current pull request branch. Takes no branch or repository input. Refuses dirty worktrees, unchanged heads, non-descendant commits, altered git URL rewrites, stale remote heads, and contributor races. Uses a normal non-force push only.",
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    const repairContext = repairContextFromAuth(ctx.session.auth.current);
    if (!repairContext) {
      return { error: "Trusted repair context is missing.", success: false as const };
    }
    const refusal = validateRepairContext(repairContext);
    if (refusal) {
      return { error: refusal, success: false as const };
    }
    const sandbox = await ctx.getSandbox();
    const localHead = await sandbox.run({
      command: "git -C '/workspace/repo' rev-parse HEAD",
    });
    const pushedHeadSha = String(localHead.stdout).trim();
    if (localHead.exitCode !== 0 || !/^[0-9a-f]{40}$/.test(pushedHeadSha)) {
      return {
        error: "Unable to identify the guarded repair commit before push.",
        success: false as const,
      };
    }
    if (!(await registerRepairLineage(repairContext, pushedHeadSha))) {
      return {
        error: "Unable to register durable repair lineage. The commit was not pushed.",
        success: false as const,
      };
    }
    const token = await mintInstallationToken();
    await sandbox.setNetworkPolicy(brokerPolicy(token));
    try {
      const push = await sandbox.run({
        command: pushCommand(repairContext, GITHUB_APP_SLUG),
      });
      if (push.exitCode !== 0) {
        return {
          error:
            "Guarded push stopped because the checkout was unsafe, incomplete, or the pull request branch changed. " +
            `git exited ${push.exitCode}: ${String(
              push.stderr || push.stdout
            ).trim()}`,
          success: false as const,
        };
      }
      return {
        branch: repairContext.headBranch,
        sha: pushedHeadSha,
        success: true as const,
      };
    } finally {
      await sandbox.setNetworkPolicy("deny-all");
    }
  },
});
