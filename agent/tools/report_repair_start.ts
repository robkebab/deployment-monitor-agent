import { defineTool } from "eve/tools";
import { z } from "zod";
import { attemptReservationFromAuth } from "../lib/github/attempt-auth.ts";
import { renewAttempt } from "../lib/github/attempt-store.ts";
import { mintInstallationToken } from "../lib/github/credentials.ts";
import {
  commentsContainMarker,
  repairStartComment,
  repairStartMarker,
} from "../lib/github/repair-reporting.ts";
import { repairContextFromAuth } from "../lib/github/repair-context.ts";

const apiBase = "https://api.github.com";

const authorization = (token: string): HeadersInit => ({
  Accept: "application/vnd.github+json",
  Authorization: `Bearer ${token}`,
  "User-Agent": "deployment-monitor-agent",
  "X-GitHub-Api-Version": "2022-11-28",
});

export default defineTool({
  approval: ({ session }) => {
    const auth = session.auth.current;
    if (repairContextFromAuth(auth) && attemptReservationFromAuth(auth)) {
      return "not-applicable";
    }
    return {
      reason:
        "Repair progress comments require a trusted failed-PR session with an active attempt reservation.",
      type: "denied",
    };
  },
  description:
    "Post the one repair-starting comment on the current trusted pull request immediately before delegating to the implementer. Repository and pull request are derived from session auth. Replays are deduplicated by a hidden marker for the failed head SHA.",
  inputSchema: z.object({
    diagnosis: z
      .string()
      .min(1)
      .max(800)
      .describe("Concise evidence-backed diagnosis supporting the repair."),
    failingStep: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe("Failed job, step, or command when known."),
  }),
  async execute(input, ctx) {
    const repairContext = repairContextFromAuth(ctx.session.auth.current);
    const reservation = attemptReservationFromAuth(ctx.session.auth.current);
    if (!repairContext || !reservation) {
      return { error: "Trusted repair session metadata is missing.", success: false as const };
    }
    if (!(await renewAttempt(reservation))) {
      return {
        error:
          "The repair attempt reservation is no longer active. No progress comment was posted.",
        success: false as const,
      };
    }
    const token = await mintInstallationToken();
    const commentsUrl =
      `${apiBase}/repos/${encodeURIComponent(repairContext.owner)}/` +
      `${encodeURIComponent(repairContext.repo)}/issues/` +
      `${repairContext.pullRequestNumber}/comments`;
    const marker = repairStartMarker(repairContext);

    for (let page = 1; page <= 10; page += 1) {
      const response = await fetch(`${commentsUrl}?per_page=100&page=${page}`, {
        headers: authorization(token),
        signal: ctx.abortSignal,
      });
      if (!response.ok) {
        return {
          error: `Unable to inspect existing pull request comments (HTTP ${response.status}).`,
          success: false as const,
        };
      }
      const comments = (await response.json()) as { body?: unknown }[];
      if (commentsContainMarker(comments, marker)) {
        return { duplicate: true, success: true as const };
      }
      if (comments.length < 100) {
        break;
      }
    }

    const response = await fetch(commentsUrl, {
      body: JSON.stringify({ body: repairStartComment(repairContext, input) }),
      headers: {
        ...authorization(token),
        "Content-Type": "application/json",
      },
      method: "POST",
      signal: ctx.abortSignal,
    });
    if (!response.ok) {
      return {
        error: `Unable to post the repair progress comment (HTTP ${response.status}).`,
        success: false as const,
      };
    }
    const posted = (await response.json()) as { html_url?: unknown; id?: unknown };
    return {
      commentId: typeof posted.id === "number" ? posted.id : null,
      duplicate: false,
      success: true as const,
      url: typeof posted.html_url === "string" ? posted.html_url : null,
    };
  },
});
