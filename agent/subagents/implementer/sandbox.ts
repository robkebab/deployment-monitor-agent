import { defineSandbox } from "eve/sandbox";
import { vercel } from "eve/sandbox/vercel";
import { repairContextFromAuth } from "../../lib/github/repair-context.ts";

export default defineSandbox({
  backend: vercel({
    networkPolicy: "deny-all",
    resources: { vcpus: 4 },
  }),
  description:
    "Isolated repair workspace for one eligible pull request. Network access starts denied and credentials are never placed in the sandbox.",
  async onSession({ ctx, use }) {
    const repairContext = repairContextFromAuth(ctx.session.auth.current);
    if (!repairContext) {
      throw new Error("Implementer session is missing trusted repair context.");
    }
    const sandbox = await use({ networkPolicy: "deny-all" });
    await sandbox.writeTextFile({
      content: `${JSON.stringify(repairContext, null, 2)}\n`,
      path: "/workspace/repair-context.json",
    });
  },
});
