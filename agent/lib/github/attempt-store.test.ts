import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { BlobPreconditionFailedError } from "@vercel/blob";
import {
  ATTEMPT_LEASE_MS,
  attemptKey,
  completeAttempt,
  renewAttempt,
  reserveAttempt,
  type AttemptIdentity,
  type AttemptRecord,
  type AttemptStoreBackend,
} from "./attempt-store.ts";

const identity: AttemptIdentity = {
  headSha: "abcdef1234567890",
  owner: "Acme",
  pullRequestNumber: 42,
  repo: "Widgets",
};

class MemoryBackend implements AttemptStoreBackend {
  private revision = 0;
  private readonly rows = new Map<string, { etag: string; record: AttemptRecord }>();

  async create(key: string, record: AttemptRecord): Promise<{ etag: string }> {
    if (this.rows.has(key)) {
      throw new BlobPreconditionFailedError();
    }
    const etag = this.nextEtag();
    this.rows.set(key, { etag, record: structuredClone(record) });
    return { etag };
  }

  async read(key: string) {
    const row = this.rows.get(key);
    return row ? structuredClone(row) : null;
  }

  async replace(key: string, record: AttemptRecord, etag: string) {
    const row = this.rows.get(key);
    if (!row || row.etag !== etag) {
      throw new BlobPreconditionFailedError();
    }
    const nextEtag = this.nextEtag();
    this.rows.set(key, { etag: nextEtag, record: structuredClone(record) });
    return { etag: nextEtag };
  }

  private nextEtag(): string {
    this.revision += 1;
    return `etag-${this.revision}`;
  }
}

describe("attemptKey", () => {
  test("builds a canonical repository and head-scoped key", () => {
    assert.equal(
      attemptKey(identity),
      "ci-attempts/acme/widgets/pull-42/abcdef1234567890.json"
    );
  });

  test("rejects values that could escape the attempt namespace", () => {
    assert.throws(() => attemptKey({ ...identity, repo: "../brain" }));
    assert.throws(() => attemptKey({ ...identity, headSha: "not a sha" }));
    assert.throws(() => attemptKey({ ...identity, pullRequestNumber: 0 }));
  });
});

describe("reserveAttempt", () => {
  test("creates the first reservation and suppresses an active duplicate", async () => {
    const backend = new MemoryBackend();
    const now = new Date("2026-08-26T12:00:00.000Z");
    const first = await reserveAttempt(identity, { backend, now });
    const duplicate = await reserveAttempt(identity, { backend, now });

    assert.equal(first.status, "reserved");
    assert.equal(duplicate.status, "active");
  });

  test("reclaims an expired investigation lease", async () => {
    const backend = new MemoryBackend();
    const started = new Date("2026-08-26T12:00:00.000Z");
    const first = await reserveAttempt(identity, { backend, now: started });
    const retried = await reserveAttempt(identity, {
      backend,
      now: new Date(started.getTime() + ATTEMPT_LEASE_MS + 1),
    });

    assert.equal(first.status, "reserved");
    assert.equal(retried.status, "reserved");
    if (first.status === "reserved" && retried.status === "reserved") {
      assert.notEqual(
        first.reservation.record.reservationId,
        retried.reservation.record.reservationId
      );
    }
  });

  test("completed attempts permanently suppress another reservation", async () => {
    const backend = new MemoryBackend();
    const first = await reserveAttempt(identity, { backend });
    assert.equal(first.status, "reserved");
    if (first.status !== "reserved") {
      return;
    }
    assert.equal(
      await completeAttempt(first.reservation, { backend }),
      true
    );
    const duplicate = await reserveAttempt(identity, { backend });
    assert.equal(duplicate.status, "completed");
  });

  test("an expired owner cannot complete a newer reservation", async () => {
    const backend = new MemoryBackend();
    const started = new Date("2026-08-26T12:00:00.000Z");
    const first = await reserveAttempt(identity, { backend, now: started });
    const second = await reserveAttempt(identity, {
      backend,
      now: new Date(started.getTime() + ATTEMPT_LEASE_MS + 1),
    });
    assert.equal(first.status, "reserved");
    assert.equal(second.status, "reserved");
    if (first.status !== "reserved") {
      return;
    }
    assert.equal(
      await completeAttempt(first.reservation, { backend }),
      false
    );
  });

  test("the active owner renews its lease and stale owners cannot", async () => {
    const backend = new MemoryBackend();
    const started = new Date("2026-08-26T12:00:00.000Z");
    const first = await reserveAttempt(identity, { backend, now: started });
    assert.equal(first.status, "reserved");
    if (first.status !== "reserved") {
      return;
    }
    assert.equal(
      await renewAttempt(first.reservation, {
        backend,
        now: new Date("2026-08-26T12:10:00.000Z"),
      }),
      true
    );
    const stillActive = await reserveAttempt(identity, {
      backend,
      now: new Date("2026-08-26T12:20:00.000Z"),
    });
    assert.equal(stillActive.status, "active");
  });
});
