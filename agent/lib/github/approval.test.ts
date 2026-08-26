import assert from "node:assert/strict";
import test from "node:test";
import type { ApprovalContext } from "eve/tools/approval";
import type { SessionAuthContext } from "eve/context";
import { repairProgressCommentPolicy } from "./approval.ts";
import { stampAttemptReservation } from "./attempt-auth.ts";
import type { AttemptReservation } from "./attempt-store.ts";
import { stampRepairContext } from "./repair-context.ts";

const baseAuth: SessionAuthContext = {
  attributes: {},
  authenticator: "github",
  principalId: "github:123",
  principalType: "user",
};

const reservation: AttemptReservation = {
  key: "ci-attempts/acme/widgets/pull-42/abcdef1.json",
  record: {
    completedAt: null,
    headSha: "abcdef1",
    leaseExpiresAt: "2026-08-26T12:15:00.000Z",
    owner: "acme",
    pullRequestNumber: 42,
    repo: "widgets",
    reservationId: "reservation-1",
    startedAt: "2026-08-26T12:00:00.000Z",
    status: "investigating",
  },
};

const contextFor = (auth: SessionAuthContext | null): ApprovalContext =>
  ({
    approvedTools: new Set<string>(),
    callId: "call-1",
    session: {
      auth: { current: auth, initiator: auth },
      id: "session-1",
      turn: { id: "turn-1", sequence: 0 },
    },
    toolInput: { diagnosis: "A specific type error." },
    toolName: "report_repair_start",
  }) as unknown as ApprovalContext;

const denied = {
  reason:
    "Repair progress comments require a trusted failed-PR session with an active attempt reservation.",
  type: "denied",
} as const;

test("repair progress comment is allowed only with both trusted scopes", () => {
  const repairAuth = stampRepairContext(baseAuth, {
    headBranch: "feature/fix-ci",
    headSha: "abcdef1",
    owner: "acme",
    pullRequestNumber: 42,
    repo: "widgets",
  });
  const fullyStamped = stampAttemptReservation(repairAuth, reservation);
  assert.equal(
    repairProgressCommentPolicy(contextFor(fullyStamped)),
    "not-applicable"
  );
});

test("repair progress comment is denied without repair context", () => {
  const result = repairProgressCommentPolicy(
    contextFor(stampAttemptReservation(baseAuth, reservation))
  );
  assert.deepEqual(result, denied);
});

test("repair progress comment is denied without attempt ownership", () => {
  const result = repairProgressCommentPolicy(
    contextFor(
      stampRepairContext(baseAuth, {
        headBranch: "feature/fix-ci",
        headSha: "abcdef1",
        owner: "acme",
        pullRequestNumber: 42,
        repo: "widgets",
      })
    )
  );
  assert.deepEqual(result, denied);
});

test("repair progress comment is denied outside a GitHub repair session", () => {
  const result = repairProgressCommentPolicy(contextFor(null));
  assert.deepEqual(result, denied);
});
