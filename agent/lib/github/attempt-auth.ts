import type { SessionAuthContext } from "eve/context";
import type { AttemptReservation } from "./attempt-store.ts";

const ATTEMPT_KEY_ATTRIBUTE = "ciAttemptKey";
const ATTEMPT_RESERVATION_ATTRIBUTE = "ciAttemptReservation";

export function stampAttemptReservation(
  auth: SessionAuthContext,
  reservation: AttemptReservation
): SessionAuthContext {
  return {
    ...auth,
    attributes: {
      ...auth.attributes,
      [ATTEMPT_KEY_ATTRIBUTE]: reservation.key,
      [ATTEMPT_RESERVATION_ATTRIBUTE]: reservation.record.reservationId,
    },
  };
}

export function attemptReservationFromAuth(
  auth: SessionAuthContext | null
): AttemptReservation | null {
  const key = auth?.attributes[ATTEMPT_KEY_ATTRIBUTE];
  const reservationId = auth?.attributes[ATTEMPT_RESERVATION_ATTRIBUTE];
  if (typeof key !== "string" || typeof reservationId !== "string") {
    return null;
  }
  return {
    key,
    record: {
      completedAt: null,
      headSha: "",
      leaseExpiresAt: "",
      owner: "",
      pullRequestNumber: 0,
      repo: "",
      reservationId,
      startedAt: "",
      status: "investigating",
    },
  };
}
