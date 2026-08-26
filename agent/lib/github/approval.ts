import type { ApprovalContext, ApprovalStatus } from "eve/tools/approval";
import { attemptReservationFromAuth } from "./attempt-auth.ts";
import { repairContextFromAuth } from "./repair-context.ts";

export function repairProgressCommentPolicy(
  ctx: ApprovalContext
): ApprovalStatus {
  const auth = ctx.session.auth.current;
  if (repairContextFromAuth(auth) && attemptReservationFromAuth(auth)) {
    return "not-applicable";
  }
  return {
    reason:
      "Repair progress comments require a trusted failed-PR session with an active attempt reservation.",
    type: "denied",
  };
}
