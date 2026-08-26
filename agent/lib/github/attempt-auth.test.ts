import assert from "node:assert/strict";
import test from "node:test";
import type { SessionAuthContext } from "eve/context";
import {
  attemptReservationFromAuth,
  stampAttemptReservation,
} from "./attempt-auth.ts";
import type { AttemptReservation } from "./attempt-store.ts";

const auth: SessionAuthContext = {
  attributes: { existing: "value" },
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

test("attempt reservation survives session auth stamping", () => {
  const stamped = stampAttemptReservation(auth, reservation);
  assert.equal(stamped.attributes.existing, "value");
  const restored = attemptReservationFromAuth(stamped);
  assert.equal(restored?.key, reservation.key);
  assert.equal(
    restored?.record.reservationId,
    reservation.record.reservationId
  );
});

test("unstamped auth has no attempt reservation", () => {
  assert.equal(attemptReservationFromAuth(auth), null);
  assert.equal(attemptReservationFromAuth(null), null);
});
