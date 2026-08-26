import assert from "node:assert/strict";
import test from "node:test";
import { BlobPreconditionFailedError } from "@vercel/blob";
import {
  claimRepairFailureHandoff,
  registerRepairLineage,
  repairLineageKey,
  type RepairLineageBackend,
  type RepairLineageRecord,
} from "./repair-lineage.ts";
import type { RepairContext } from "./repair-context.ts";

class MemoryBackend implements RepairLineageBackend {
  private revision = 0;
  private readonly rows = new Map<
    string,
    { etag: string; record: RepairLineageRecord }
  >();

  async create(key: string, record: RepairLineageRecord) {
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

  async replace(key: string, record: RepairLineageRecord, etag: string) {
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

const context: RepairContext = {
  headBranch: "feature/fix-ci",
  headSha: "a".repeat(40),
  owner: "Acme",
  pullRequestNumber: 42,
  repo: "Widgets",
};
const pushedHeadSha = "b".repeat(40);

test("repair lineage key is repository, PR, and pushed-head scoped", () => {
  assert.equal(
    repairLineageKey({
      owner: context.owner,
      pullRequestNumber: context.pullRequestNumber,
      pushedHeadSha,
      repo: context.repo,
    }),
    `ci-repair-heads/acme/widgets/pull-42/${pushedHeadSha}.json`
  );
});

test("registration is idempotent for the same repair lineage", async () => {
  const backend = new MemoryBackend();
  assert.equal(
    await registerRepairLineage(context, pushedHeadSha, { backend }),
    true
  );
  assert.equal(
    await registerRepairLineage(context, pushedHeadSha, { backend }),
    true
  );
});

test("only one delivery can claim the follow-up failure handoff", async () => {
  const backend = new MemoryBackend();
  await registerRepairLineage(context, pushedHeadSha, { backend });
  const identity = {
    owner: context.owner,
    pullRequestNumber: context.pullRequestNumber,
    pushedHeadSha,
    repo: context.repo,
  };
  const first = await claimRepairFailureHandoff(identity, { backend });
  const duplicate = await claimRepairFailureHandoff(identity, { backend });
  assert.equal(first?.status, "handed-off");
  assert.equal(first?.originalHeadSha, context.headSha);
  assert.equal(duplicate, null);
});

test("an unrelated failed head has no repair lineage", async () => {
  const backend = new MemoryBackend();
  assert.equal(
    await claimRepairFailureHandoff(
      {
        owner: context.owner,
        pullRequestNumber: context.pullRequestNumber,
        pushedHeadSha,
        repo: context.repo,
      },
      { backend }
    ),
    null
  );
});
