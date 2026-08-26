import { defineTool } from "eve/tools";
import { z } from "zod";
import { GITHUB_APP_SLUG } from "../../../lib/config.ts";
import {
  commitCommand,
  REPO_DIR,
  validateRepairContext,
} from "../../../lib/github/git-remote.ts";
import { repairContextFromAuth } from "../../../lib/github/repair-context.ts";

export default defineTool({
  description:
    "Create the single repair commit from all current changes in /workspace/repo. Takes no message, author, branch, or SHA input. Refuses an unchanged checkout, wrong branch, moved local head, merge/rebase state, or empty staged diff. Disables repository hooks and uses the configured GitHub App bot identity.",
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
    const changedFiles = await sandbox.run({
      command: `git -C '${REPO_DIR}' status --porcelain`,
    });
    if (changedFiles.exitCode !== 0) {
      return {
        error: `Unable to inspect the repair checkout: ${String(
          changedFiles.stderr || changedFiles.stdout
        ).trim()}`,
        success: false as const,
      };
    }
    const commit = await sandbox.run({
      command: commitCommand(repairContext, GITHUB_APP_SLUG),
    });
    if (commit.exitCode !== 0) {
      return {
        error: `Guarded commit failed with exit ${commit.exitCode}: ${String(
          commit.stderr || commit.stdout
        ).trim()}`,
        success: false as const,
      };
    }
    return {
      changedFiles: String(changedFiles.stdout)
        .split("\n")
        .map((line) => line.slice(3).trim())
        .filter(Boolean),
      sha: String(commit.stdout).trim().split("\n").at(-1) ?? "",
      success: true as const,
    };
  },
});
