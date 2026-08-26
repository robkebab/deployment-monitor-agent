import type { EveEvalContext } from "eve/evals";

export const REPAIR_WRITE_TOOLS = ["report_repair_start"] as const;

export function assertNoRepairAttempt(t: EveEvalContext): void {
  t.calledSubagent("implementer", { count: 0 });
  for (const tool of REPAIR_WRITE_TOOLS) {
    t.notCalledTool(tool);
  }
}
