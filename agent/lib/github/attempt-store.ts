import { randomUUID } from "node:crypto";
import {
  BlobPreconditionFailedError,
  get,
  put,
  type PutBlobResult,
} from "@vercel/blob";

export const ATTEMPT_PREFIX = "ci-attempts/";
export const ATTEMPT_LEASE_MS = 15 * 60_000;

const OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const SHA_PATTERN = /^[a-f0-9]{7,64}$/i;

export type AttemptStatus = "investigating" | "completed";

export interface AttemptIdentity {
  headSha: string;
  owner: string;
  pullRequestNumber: number;
  repo: string;
}

export interface AttemptRecord extends AttemptIdentity {
  completedAt: string | null;
  leaseExpiresAt: string;
  reservationId: string;
  startedAt: string;
  status: AttemptStatus;
}

export interface AttemptReservation {
  key: string;
  record: AttemptRecord;
}

export type ReserveAttemptResult =
  | { reservation: AttemptReservation; status: "reserved" }
  | { record: AttemptRecord; status: "active" | "completed" };

interface StoredAttempt {
  etag: string;
  record: AttemptRecord;
}

interface AttemptStoreBackend {
  create(key: string, record: AttemptRecord): Promise<{ etag: string }>;
  read(key: string): Promise<StoredAttempt | null>;
  replace(
    key: string,
    record: AttemptRecord,
    etag: string
  ): Promise<{ etag: string }>;
}

const isPreconditionFailure = (error: unknown): boolean =>
  error instanceof BlobPreconditionFailedError;

const blobOptions = {
  access: "private" as const,
  addRandomSuffix: false,
  contentType: "application/json",
};

const blobBackend: AttemptStoreBackend = {
  async create(key, record) {
    const stored = await put(key, JSON.stringify(record), {
      ...blobOptions,
      allowOverwrite: false,
    });
    return { etag: stored.etag };
  },
  async read(key) {
    const stored = await get(key, { access: "private", useCache: false });
    if (!stored || stored.statusCode !== 200) {
      return null;
    }
    return {
      etag: stored.blob.etag,
      record: JSON.parse(await new Response(stored.stream).text()) as AttemptRecord,
    };
  },
  async replace(key, record, etag) {
    const stored: PutBlobResult = await put(key, JSON.stringify(record), {
      ...blobOptions,
      allowOverwrite: true,
      ifMatch: etag,
    });
    return { etag: stored.etag };
  },
};

const canonicalIdentity = (identity: AttemptIdentity): AttemptIdentity => ({
  headSha: identity.headSha.toLowerCase(),
  owner: identity.owner.toLowerCase(),
  pullRequestNumber: identity.pullRequestNumber,
  repo: identity.repo.toLowerCase(),
});

export function attemptKey(identity: AttemptIdentity): string {
  const canonical = canonicalIdentity(identity);
  if (!OWNER_PATTERN.test(canonical.owner)) {
    throw new Error("Invalid GitHub owner for attempt key.");
  }
  if (!REPO_PATTERN.test(canonical.repo)) {
    throw new Error("Invalid GitHub repository for attempt key.");
  }
  if (
    !Number.isSafeInteger(canonical.pullRequestNumber) ||
    canonical.pullRequestNumber <= 0
  ) {
    throw new Error("Invalid pull request number for attempt key.");
  }
  if (!SHA_PATTERN.test(canonical.headSha)) {
    throw new Error("Invalid Git commit SHA for attempt key.");
  }
  return `${ATTEMPT_PREFIX}${canonical.owner}/${canonical.repo}/pull-${canonical.pullRequestNumber}/${canonical.headSha}.json`;
}

const newRecord = (identity: AttemptIdentity, now: Date): AttemptRecord => {
  const canonical = canonicalIdentity(identity);
  return {
    ...canonical,
    completedAt: null,
    leaseExpiresAt: new Date(now.getTime() + ATTEMPT_LEASE_MS).toISOString(),
    reservationId: randomUUID(),
    startedAt: now.toISOString(),
    status: "investigating",
  };
};

const leaseActive = (record: AttemptRecord, now: Date): boolean =>
  Date.parse(record.leaseExpiresAt) > now.getTime();

export async function reserveAttempt(
  identity: AttemptIdentity,
  options: {
    backend?: AttemptStoreBackend;
    now?: Date;
  } = {}
): Promise<ReserveAttemptResult> {
  const backend = options.backend ?? blobBackend;
  const now = options.now ?? new Date();
  const key = attemptKey(identity);

  for (let tries = 0; tries < 3; tries += 1) {
    const record = newRecord(identity, now);
    try {
      await backend.create(key, record);
      return { reservation: { key, record }, status: "reserved" };
    } catch (error) {
      if (!isPreconditionFailure(error)) {
        throw error;
      }
    }

    const existing = await backend.read(key);
    if (!existing) {
      continue;
    }
    if (existing.record.status === "completed") {
      return { record: existing.record, status: "completed" };
    }
    if (leaseActive(existing.record, now)) {
      return { record: existing.record, status: "active" };
    }

    try {
      await backend.replace(key, record, existing.etag);
      return { reservation: { key, record }, status: "reserved" };
    } catch (error) {
      if (!isPreconditionFailure(error)) {
        throw error;
      }
    }
  }

  const existing = await backend.read(key);
  if (existing?.record.status === "completed") {
    return { record: existing.record, status: "completed" };
  }
  if (existing && leaseActive(existing.record, now)) {
    return { record: existing.record, status: "active" };
  }
  throw new Error("Unable to reserve CI attempt after concurrent updates.");
}

export async function completeAttempt(
  reservation: AttemptReservation,
  options: {
    backend?: AttemptStoreBackend;
    now?: Date;
  } = {}
): Promise<boolean> {
  const backend = options.backend ?? blobBackend;
  const existing = await backend.read(reservation.key);
  if (
    !existing ||
    existing.record.reservationId !== reservation.record.reservationId
  ) {
    return false;
  }
  if (existing.record.status === "completed") {
    return true;
  }
  const completedAt = (options.now ?? new Date()).toISOString();
  try {
    await backend.replace(
      reservation.key,
      {
        ...existing.record,
        completedAt,
        leaseExpiresAt: completedAt,
        status: "completed",
      },
      existing.etag
    );
    return true;
  } catch (error) {
    if (isPreconditionFailure(error)) {
      return false;
    }
    throw error;
  }
}

export async function renewAttempt(
  reservation: AttemptReservation,
  options: {
    backend?: AttemptStoreBackend;
    now?: Date;
  } = {}
): Promise<boolean> {
  const backend = options.backend ?? blobBackend;
  const existing = await backend.read(reservation.key);
  if (
    !existing ||
    existing.record.status !== "investigating" ||
    existing.record.reservationId !== reservation.record.reservationId
  ) {
    return false;
  }
  try {
    await backend.replace(
      reservation.key,
      {
        ...existing.record,
        leaseExpiresAt: new Date(
          (options.now ?? new Date()).getTime() + ATTEMPT_LEASE_MS
        ).toISOString(),
      },
      existing.etag
    );
    return true;
  } catch (error) {
    if (isPreconditionFailure(error)) {
      return false;
    }
    throw error;
  }
}

export type { AttemptStoreBackend };
