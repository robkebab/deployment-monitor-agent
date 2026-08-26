import { defineAgent, defineDynamic } from "eve";
import { repairContextFromAuth } from "../../lib/github/repair-context.ts";

const implementer = () =>
  defineAgent({
    description:
      "Implement one minimal repair for the current failing GitHub pull request in an isolated sandbox. Use only the trusted repair coordinates already attached to the session. Refuse unrelated work, branch changes, default-branch work, or a second repair attempt.",
    model: "zai/glm-5.2",
    outputSchema: {
      additionalProperties: false,
      properties: {
        changes: {
          items: { type: "string" },
          type: "array",
        },
        commitSha: {
          type: ["string", "null"],
        },
        limitations: {
          items: { type: "string" },
          type: "array",
        },
        outcome: {
          enum: ["repaired", "declined", "blocked"],
          type: "string",
        },
        verification: {
          items: { type: "string" },
          type: "array",
        },
      },
      required: [
        "outcome",
        "commitSha",
        "changes",
        "verification",
        "limitations",
      ],
      type: "object",
    },
  });

export default defineDynamic({
  events: {
    "session.started": (_event, ctx) =>
      repairContextFromAuth(ctx.session.auth.current) ? implementer() : null,
  },
});
