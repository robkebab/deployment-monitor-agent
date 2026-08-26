import { connectGitHubCredentials } from "@vercel/connect/eve";
import {
  defaultGitHubAuth,
  githubChannel,
  type GitHubCheckSuiteEvent,
  type GitHubInboundContext,
} from "eve/channels/github";
import {
  GITHUB_APP_SLUG,
  GITHUB_CONNECTOR,
  GITHUB_ORGANIZATION,
} from "../lib/config.ts";
import {
  checkSuiteCandidate,
  currentPullRequestEligible,
  type PullRequestSnapshot,
} from "../lib/github/event-eligibility.ts";
import {
  attemptReservationFromAuth,
  stampAttemptReservation,
} from "../lib/github/attempt-auth.ts";
import { stampRepairContext } from "../lib/github/repair-context.ts";
import { claimRepairFailureHandoff } from "../lib/github/repair-lineage.ts";
import {
  completeAttempt,
  reserveAttempt,
  renewAttempt,
} from "../lib/github/attempt-store.ts";

const credentials = connectGitHubCredentials(GITHUB_CONNECTOR);

const INVESTIGATION_TASK = (suite: GitHubCheckSuiteEvent): string =>
  [
    "A GitHub Actions check suite failed on the current commit of this open pull request.",
    `Investigate check suite ${suite.checkSuiteId} at commit ${suite.headSha}.`,
    "Diagnose the failure. If and only if the evidence supports one narrow, safe, verifiable repository repair, delegate exactly once to the implementer. Otherwise report the reason no change was made.",
  ].join("\n\n");

const HANDOFF_TASK = (
  suite: GitHubCheckSuiteEvent,
  originalHeadSha: string
): string =>
  [
    "The single automated repair commit also failed GitHub Actions.",
    `The failed agent-created commit is ${suite.headSha}; its original attempted head was ${originalHeadSha}.`,
    "Do not delegate, edit, commit, push, or start another automated repair. Investigate the new failure read-only and post a concise human handoff with evidence, limitations, and the most useful next troubleshooting step.",
  ].join("\n\n");

async function getPullRequestSnapshot(
  ctx: GitHubInboundContext,
  pullRequestNumber: number
): Promise<PullRequestSnapshot | null> {
  const response = await ctx.github.request<{
    head?: {
      ref?: unknown;
      repo?: { full_name?: unknown } | null;
      sha?: unknown;
    };
    number?: unknown;
    state?: unknown;
  }>({
    method: "GET",
    path: `/repos/${encodeURIComponent(ctx.repository.owner)}/${encodeURIComponent(ctx.repository.name)}/pulls/${pullRequestNumber}`,
  });
  const data = response.body;
  if (!data || typeof data !== "object") {
    return null;
  }
  return {
    headBranch: typeof data.head?.ref === "string" ? data.head.ref : undefined,
    headRepoFullName:
      typeof data.head?.repo?.full_name === "string"
        ? data.head.repo.full_name
        : undefined,
    headSha: typeof data.head?.sha === "string" ? data.head.sha : undefined,
    number: typeof data.number === "number" ? data.number : pullRequestNumber,
    state: typeof data.state === "string" ? data.state : undefined,
  };
}

export default githubChannel({
  botName: GITHUB_APP_SLUG,
  credentials,
  events: {
    async "action.result"(_event, _channel, sessionContext) {
      const reservation = attemptReservationFromAuth(
        sessionContext.session.auth.current
      );
      if (reservation) {
        await renewAttempt(reservation);
      }
    },
    async "turn.completed"(_event, _channel, sessionContext) {
      const reservation = attemptReservationFromAuth(
        sessionContext.session.auth.current
      );
      if (reservation) {
        await completeAttempt(reservation);
      }
    },
  },
  onCheckSuite: async (ctx, suite) => {
    const candidate = checkSuiteCandidate(
      GITHUB_ORGANIZATION,
      ctx.repository,
      suite
    );
    if (!candidate.eligible) {
      return null;
    }
    const pullRequestNumber = suite.pullRequests[0];
    if (pullRequestNumber === undefined) {
      return null;
    }
    const pullRequest = await getPullRequestSnapshot(ctx, pullRequestNumber);
    if (
      !pullRequest ||
      !currentPullRequestEligible(ctx.repository, suite, pullRequest).eligible
    ) {
      return null;
    }
    if (!pullRequest.headBranch) {
      return null;
    }
    const handoff = await claimRepairFailureHandoff({
      owner: ctx.repository.owner,
      pullRequestNumber,
      pushedHeadSha: suite.headSha!,
      repo: ctx.repository.name,
    });
    if (handoff) {
      return {
        auth: defaultGitHubAuth(ctx),
        context: [HANDOFF_TASK(suite, handoff.originalHeadSha)],
        title: `Hand off failed automated repair on ${ctx.repository.fullName}#${pullRequestNumber}`,
      };
    }
    const attempt = await reserveAttempt({
      headSha: suite.headSha!,
      owner: ctx.repository.owner,
      pullRequestNumber,
      repo: ctx.repository.name,
    });
    if (attempt.status !== "reserved") {
      return null;
    }
    const auth = stampRepairContext(
      stampAttemptReservation(defaultGitHubAuth(ctx), attempt.reservation),
      {
        headBranch: pullRequest.headBranch,
        headSha: suite.headSha!,
        owner: ctx.repository.owner,
        pullRequestNumber,
        repo: ctx.repository.name,
      }
    );
    return {
      auth,
      context: [INVESTIGATION_TASK(suite)],
      title: `Investigate failed CI on ${ctx.repository.fullName}#${pullRequestNumber}`,
    };
  },
  onComment: () => null,
});
