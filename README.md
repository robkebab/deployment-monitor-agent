# deployment-monitor-agent

This is an [eve](https://eve.dev) agent bootstrapped with [`eve init`](https://eve.dev/docs/reference/cli#eve-init).

## Getting started

First, run the development server:

```bash
eve dev
```

The development TUI opens an interactive session where you can send messages to your agent.

Start by editing `agent/instructions.md` to define the agent's identity, purpose, tone, and response guidelines. Configure its model and runtime behavior in `agent/agent.ts`.

Add capabilities under `agent/`, including tools, connections, channels, skills, subagents, and schedules. eve reloads your changes as you work.

## Current scope

The first implemented slice is read-only GitHub Actions failure intake for pull requests. A completed failed `check_suite` event starts an investigation only when:

- The repository belongs to `GITHUB_ORGANIZATION`.
- GitHub Actions produced the failed suite.
- The suite is associated with an open pull request.
- The pull request branch is in the same repository, not a fork.
- The failed SHA is still the pull request's current head.

The agent reads CI and pull request context, then posts its diagnosis as the native GitHub channel reply. It cannot edit, commit, push, rerun workflows, merge, or modify repository settings in this slice.

Attempt reservations are stored in Vercel Blob. A deterministic key scopes each investigation to repository, pull request, and head SHA. Atomic create-only writes suppress concurrent webhook deliveries, active investigations renew a 15-minute lease after tool actions, successful investigations are marked complete, and an interrupted investigation can be retried after its lease expires.

## GitHub setup

Copy `.env.example` to your local environment configuration and set the organization and connector values. The GitHub App must be installed on the repositories to monitor and its Connect trigger must deliver `check_suite` events to `/eve/v1/github`.

The GitHub App permissions for this slice should be read-only for repository contents, pull requests, commits, and checks, plus permission to create pull request timeline comments. Do not grant merge, administration, secret, or workflow-write permissions. Provision a private Vercel Blob store and expose its store ID to the project; Blob operations authenticate with the project OIDC token in production.

Run the local checks with:

```bash
npm test
npm run typecheck
npm run build
```

The broader architecture and future repair phases are documented in [`docs/implementation-plan.md`](./docs/implementation-plan.md).

## Learn more

To learn more about eve, explore these resources:

- [eve documentation](https://eve.dev/docs) — learn about eve's features and authoring APIs.
- [Build an Agent tutorial](https://eve.dev/docs/tutorial/first-agent) — build and deploy an agent step by step.
- [eve on GitHub](https://github.com/vercel/eve) — view the source and contribute.

## Deploy on Vercel

Deploy your agent to [Vercel](https://vercel.com) from the project root:

```bash
eve deploy
```

`eve deploy` links a Vercel project if needed and deploys the agent to production. See the [eve deployment documentation](https://eve.dev/docs/guides/deployment/vercel) for authentication, environment variables, and deployment options.
