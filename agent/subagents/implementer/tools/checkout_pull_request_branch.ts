import { defineTool } from "eve/tools";
import { z } from "zod";
import { mintInstallationToken } from "../../../lib/github/credentials.ts";
import {
  brokerPolicy,
  checkoutCommand,
  REPO_DIR,
  validateRepairContext,
} from "../../../lib/github/git-remote.ts";
import { repairContextFromAuth } from "../../../lib/github/repair-context.ts";

export default defineTool({
  description:
    "Securely fetch and check out the exact trusted head SHA of the current same-repository pull request into /workspace/repo. Takes no repository, branch, or SHA input; all coordinates come from immutable session auth. Call once before inspecting or editing files.",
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
    const token = await mintInstallationToken();
    await sandbox.setNetworkPolicy(brokerPolicy(token));
    try {
      const checkout = await sandbox.run({ command: checkoutCommand(repairContext) });
      if (checkout.exitCode !== 0) {
        return {
          error: `Secure checkout failed with exit ${checkout.exitCode}: ${String(
            checkout.stderr || checkout.stdout
          ).trim()}`,
          success: false as const,
        };
      }
      return {
        branch: repairContext.headBranch,
        path: REPO_DIR,
        sha: repairContext.headSha,
        success: true as const,
      };
    } finally {
      await sandbox.setNetworkPolicy("deny-all");
    }
  },
});
