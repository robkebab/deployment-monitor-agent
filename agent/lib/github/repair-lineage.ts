import {
  BlobPreconditionFailedError,
  get,
  put,
  type PutBlobResult,
} from "@vercel/blob";
import type { RepairContext } from "./repair-context.ts";

export const REPAIR_LINEAGE_PREFIX = "ci-repair-heads/";

const OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const SHA_PATTERN = /^[a-f0-9]{40}$/i;

export interface RepairLineageIdentity {
  owner: string;
  pullRequestNumber: number;
  pushedHeadSha: string;
  repo: string;
}

export interface RepairLineageRecord extends RepairLineageIdentity {
  handoffAt: string | null;
  originalHeadSha: string;
  pushedAt: string;
  status: "pushed" | "handed-off";
}

interface StoredLineage {
  etag: string;
  record: RepairLineageRecord;
}

export interface RepairLineageBackend {
  create(key: string, record: RepairLineageRecord): Promise<{ etag: string }>;
  read(key: string): Promise<StoredLineage | null>;
  replace(
    key: string,
    record: RepairLineageRecord,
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

const blobBackend: RepairLineageBackend = {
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
      record: JSON.parse(
        await new Response(stored.stream).text()
      ) as RepairLineageRecord,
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

const canonicalIdentity = (
  identity: RepairLineageIdentity
): RepairLineageIdentity => ({
  owner: identity.owner.toLowerCase(),
  pullRequestNumber: identity.pullRequestNumber,
  pushedHeadSha: identity.pushedHeadSha.toLowerCase(),
  repo: identity.repo.toLowerCase(),
});

export function repairLineageKey(identity: RepairLineageIdentity): string {
  const canonical = canonicalIdentity(identity);
  if (!OWNER_PATTERN.test(canonical.owner)) {
    throw new Error("Invalid GitHub owner for repair lineage.");
  }
  if (!REPO_PATTERN.test(canonical.repo)) {
    throw new Error("Invalid GitHub repository for repair lineage.");
  }
  if (
    !Number.isSafeInteger(canonical.pullRequestNumber) ||
    canonical.pullRequestNumber < 1
  ) {
    throw new Error("Invalid pull request number for repair lineage.");
  }
  if (!SHA_PATTERN.test(canonical.pushedHeadSha)) {
    throw new Error("Invalid pushed commit SHA for repair lineage.");
  }
  return (
    `${REPAIR_LINEAGE_PREFIX}${canonical.owner}/${canonical.repo}/` +
    `pull-${canonical.pullRequestNumber}/${canonical.pushedHeadSha}.json`
  );
}

export async function registerRepairLineage(
  context: RepairContext,
  pushedHeadSha: string,
  options: { backend?: RepairLineageBackend; now?: Date } = {}
): Promise<boolean> {
  const backend = options.backend ?? blobBackend;
  const identity = canonicalIdentity({
    owner: context.owner,
    pullRequestNumber: context.pullRequestNumber,
    pushedHeadSha,
    repo: context.repo,
  });
  const key = repairLineageKey(identity);
  const record: RepairLineageRecord = {
    ...identity,
    handoffAt: null,
    originalHeadSha: context.headSha.toLowerCase(),
    pushedAt: (options.now ?? new Date()).toISOString(),
    status: "pushed",
  };
  try {
    await backend.create(key, record);
    return true;
  } catch (error) {
    if (!isPreconditionFailure(error)) {
      throw error;
    }
  }
  const existing = await backend.read(key);
  return (
    existing?.record.originalHeadSha === record.originalHeadSha &&
    existing.record.pushedHeadSha === record.pushedHeadSha
  );
}

export async function claimRepairFailureHandoff(
  identity: RepairLineageIdentity,
  options: { backend?: RepairLineageBackend; now?: Date } = {}
): Promise<RepairLineageRecord | null> {
  const backend = options.backend ?? blobBackend;
  const key = repairLineageKey(identity);
  const existing = await backend.read(key);
  if (!existing || existing.record.status !== "pushed") {
    return null;
  }
  const handoffAt = (options.now ?? new Date()).toISOString();
  const handedOff: RepairLineageRecord = {
    ...existing.record,
    handoffAt,
    status: "handed-off",
  };
  try {
    await backend.replace(key, handedOff, existing.etag);
    return handedOff;
  } catch (error) {
    if (isPreconditionFailure(error)) {
      return null;
    }
    throw error;
  }
}
