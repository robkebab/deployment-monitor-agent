import type { RepairContext } from "./repair-context.ts";

const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function repairStartMarker(context: RepairContext): string {
  return `<!-- deployment-monitor-agent:repair-start:${context.headSha} -->`;
}

const concise = (value: string, maximumLength: number): string =>
  value
    .replace(CONTROL_CHARACTERS, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maximumLength);

export function repairStartComment(
  context: RepairContext,
  input: { diagnosis: string; failingStep?: string }
): string {
  const diagnosis = concise(input.diagnosis, 800);
  const failingStep = input.failingStep
    ? concise(input.failingStep, 200)
    : "the failed GitHub Actions check";
  return [
    repairStartMarker(context),
    "## Automated CI repair starting",
    "",
    `I’m making the single automated repair attempt for commit \`${context.headSha}\`.`,
    "",
    `**Failure:** ${failingStep}`,
    "",
    `**Diagnosis:** ${diagnosis}`,
    "",
    "I’ll stop without pushing if the pull request branch changes or the repair cannot be verified safely.",
  ].join("\n");
}

export function commentsContainMarker(
  comments: readonly { body?: unknown }[],
  marker: string
): boolean {
  return comments.some(
    (comment) =>
      typeof comment.body === "string" && comment.body.includes(marker)
  );
}
