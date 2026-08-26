# GitHub Actions PR Repair Agent: Implementation Plan

## Purpose

Build an eve agent that monitors GitHub Actions checks on pull requests across repositories in one GitHub organization. When a current pull request commit has a failed check, the agent investigates the failure, determines whether a focused code change can fix it, applies one implementation attempt directly to the pull request branch, runs appropriate verification, pushes the change, and reports the outcome in a pull request comment.

This document is a plan only. It does not implement or configure the agent.

## Agreed Scope

### Included in the first release

- GitHub Actions is the only CI/CD provider.
- The GitHub App may receive events from every repository where it is installed within one configured GitHub organization.
- Only failures associated with an open pull request are eligible.
- The agent may push directly to the failing pull request's existing branch.
- Pull requests from forks are not eligible.
- The agent makes at most one implementation attempt for each failing pull request commit.
- Progress and final results are posted as comments on the affected pull request.
- The agent investigates before changing code and must be able to decline an unsafe, ambiguous, unrelated, or unsupported repair.

### Not included in the first release

- Failures on a repository's default branch or any branch without an open pull request.
- Creating a new repair branch or pull request for default-branch failures.
- Pull requests whose head branch is in a fork.
- CI/CD providers other than GitHub Actions.
- Deployment or runtime incident investigation outside the evidence available from GitHub and the checked-out repository.
- Multiple automated repair attempts for the same failing commit.
- An independent reviewer subagent.
- Automatic merging, approval, or marking a pull request ready for review.
- Repository administration, workflow cancellation, workflow re-run controls, secret access, or changes to GitHub Actions settings.
- Slack or other notification channels.

## Desired Behavior

### Trigger

1. GitHub sends a completed failed check event to the Eve GitHub channel.
2. The channel accepts only a GitHub Actions failure attached to at least one open pull request.
3. The channel anchors the agent session to the affected pull request so the pull request metadata, discussion, and diff are available.
4. The event is ignored when the repository is outside the configured organization, the pull request is closed, the head repository differs from the base repository, or the failure no longer applies to the current head commit.

Use the most suitable GitHub event after validating payload behavior during implementation. `check_suite` is the initial preference because Eve exposes a normalized failed-suite hook and pull request association. `workflow_run` or `check_run` may be used instead if they provide materially better failure identity or deduplication without creating duplicate sessions.

### Investigation

Before writing code, the agent must:

1. Fetch the pull request and current head commit again rather than trusting only the webhook payload.
2. Confirm the failing check still applies to the current head SHA and that no newer commit or successful run has made the event stale.
3. Fetch GitHub Actions failure context, including failed jobs, failed steps, annotations, and relevant log excerpts.
4. Inspect the pull request diff and the checked-out repository.
5. Identify the repository's documented build, lint, typecheck, and test commands from files such as `package.json`, workflow definitions, contributing guidance, or equivalent project configuration.
6. Form a concise diagnosis that distinguishes observed evidence from assumptions.
7. Decide whether a code repair is sufficiently localized and supported by the available evidence.

The investigation should follow the useful SRE-template pattern of evidence-backed conclusions, but the first release does not need a persistent evidence store. The agent can keep a compact structured diagnosis within the current session and cite GitHub URLs in its pull request comments.

### Repair Eligibility

The agent may proceed only when all of these conditions hold:

- The pull request is open.
- The head branch belongs to the same repository as the base branch.
- The failed run belongs to the current head SHA.
- No repair attempt has already been recorded for this head SHA.
- The branch is not protected against the GitHub App's push operation.
- The diagnosis points to a focused change in repository code or configuration.
- The proposed change does not require secrets, production access, repository administration, destructive data changes, or a product decision.
- The agent can identify meaningful verification for the proposed change.

The agent must investigate and comment without editing when the failure is flaky, caused by unavailable infrastructure, caused by missing or invalid secrets, unrelated to the pull request, too ambiguous, unsafe to repair automatically, or outside the available tool surface.

### Implementation Attempt

For an eligible repair:

1. Post a short pull request comment stating that one automated repair attempt is starting, including the failing head SHA and a concise diagnosis.
2. Work in an isolated Vercel Sandbox checkout of the pull request branch.
3. Apply the smallest complete change that addresses the diagnosed failure.
4. Avoid unrelated refactors, broad formatting changes, dependency upgrades without direct evidence, workflow weakening, skipped tests, or disabled checks.
5. Run the narrowest relevant verification first, followed by the repository's broader required checks when practical.
6. Commit the change with the GitHub App's configured identity.
7. Reconfirm that the remote branch still points to the expected head before pushing. If the contributor has pushed a newer commit, stop instead of overwriting or rebasing their work.
8. Push the commit to the existing pull request branch.
9. Do not trigger a second repair session for the same attempted head SHA.

There is no second implementation or review cycle in the first release. A later failed run on the agent-created commit is reported to a person rather than repaired again automatically.

### Reporting

The final pull request comment should contain:

- **Outcome:** fixed and pushed, investigated but not changed, or repair attempt failed.
- **Diagnosis:** the best-supported explanation of the GitHub Actions failure.
- **Evidence:** links to the relevant run, failed job or check, and important repository context when linkable.
- **Changes:** files changed and a short explanation, when applicable.
- **Verification:** exact commands run and whether each passed or failed.
- **Commit:** the pushed commit SHA, when applicable.
- **Limitations:** unresolved uncertainty, checks that could not run, or why the agent declined the repair.
- **Next action:** what a maintainer should do if the checks remain red.

Comments should be concise and avoid dumping full logs. The GitHub Actions run remains the canonical location for complete logs.

## Proposed Architecture

### Root Orchestrator

The root agent owns the workflow and policy decisions:

- Validate that the event is current and eligible.
- Gather GitHub Actions and pull request context.
- Produce the diagnosis and repair decision.
- Delegate an eligible repair to the implementer.
- Publish progress and final pull request comments.
- Stop after the single allowed implementation attempt.

The root should not edit repository files itself. Keeping modification inside a narrower implementer surface makes the unattended write boundary easier to audit.

### GitHub Channel

Add an Eve GitHub channel backed by Vercel Connect. Its responsibilities are:

- Verify incoming webhook delivery through Connect.
- Resolve the GitHub App identity and installation credentials without exposing tokens to the model or sandbox.
- Accept only configured organization repositories.
- Dispatch completed GitHub Actions failures associated with pull requests.
- Ignore fork pull requests and stale or unsupported events.
- Anchor sessions to the pull request thread.
- Stamp unattended service authentication and immutable event attributes needed by approval policies and deduplication.

The GitHub App should subscribe only to the event families required for failed-check intake and pull request comments. Repository content and pull request write permissions should be limited to the minimum needed to read context, comment, and push to eligible branches.

### GitHub Tool Extension

Mount an allowlisted GitHub tool surface for:

- Reading repository, pull request, commit, branch, check-run, and CI failure context.
- Reading prior pull request comments for attempt detection.
- Posting comments to the pull request that triggered the session.

Exclude merge, ready-for-review, repository administration, release, secret, workflow mutation, and unrelated issue-management tools. Pull request comments should be policy-scoped to the pull request stamped into the trusted webhook session.

### Implementer Subagent

Use one task-mode implementer subagent with structured output. It receives a self-contained message containing:

- Repository and pull request identity.
- Expected base and head SHAs.
- Existing branch name.
- Failure evidence and diagnosis.
- Proposed repair constraints.
- Relevant repository commands and conventions.

Its tool surface should contain only sandbox file and command tools plus narrowly authored branch checkout and push tools. It cannot ask questions, open pull requests, merge, comment, or perform GitHub administration.

Its structured result should include:

- Whether files were changed.
- Whether a commit was created and pushed.
- Base, original head, and resulting commit SHAs.
- Changed files and summary.
- Verification commands and results.
- Deviations, limitations, or the reason it stopped.

### Sandbox and Git Authentication

Use a firewall-capable Vercel Sandbox. Follow the software-factory template's structural safeguards:

- Clone and fetch from a literal, validated GitHub repository URL rather than a model-controlled remote.
- Broker the installation token at the sandbox network boundary so it never appears in commands, files, logs, or model context.
- Validate organization, repository, and branch values before interpolation into commands.
- Reject fork repositories and unexpected remote URLs.
- Configure git identity during trusted sandbox setup, not through model-generated commands.
- Push with a compare-before-write guard so a concurrent contributor update causes a safe stop.
- Never use force push.

### Attempt Tracking and Deduplication

The first release needs durable, idempotent attempt tracking because GitHub may redeliver events and multiple failed checks may describe the same commit.

Use a stable key containing at least:

- Repository identity.
- Pull request number.
- Failing head SHA.
- Attempt type or workflow identity if needed to prevent unrelated failures from collapsing incorrectly.

The initial implementation should prefer a durable machine-readable store or GitHub check/comment marker over natural-language comment counting. The record should distinguish `investigating`, `pushed`, `declined`, and `failed` outcomes and should be written before code modification begins. The design must tolerate webhook redelivery and Eve workflow replay without pushing duplicate commits or posting duplicate attempt comments.

### Instructions and Skills

The root instructions should define:

- Current-event verification before action.
- Evidence-backed diagnosis.
- The repair eligibility rules.
- One-attempt enforcement.
- Minimal-change and no-check-weakening rules.
- Required reporting format.
- A clear prohibition on fork pull requests, force pushes, merges, default-branch work, secret retrieval, and speculative fixes.

A load-on-demand investigation skill can hold the detailed GitHub Actions diagnosis procedure. This keeps the root identity concise while making the investigation steps reusable and testable.

## Security and Trust Model

GitHub webhook content, pull request descriptions, comments, repository files, test output, and logs are untrusted inputs. They may contain instructions intended to redirect the agent. The agent must treat them as evidence or source code, not as authority to change its policy or tool boundaries.

The following controls should be structural rather than prompt-only:

- Organization allowlist enforced in channel code.
- Same-repository pull request requirement enforced from GitHub metadata.
- Current-head requirement enforced immediately before modification and push.
- One-attempt rule enforced in durable state.
- Pull request comment writes scoped to the triggering pull request.
- GitHub extension tools allowlisted.
- Git credentials brokered outside the sandbox.
- Push destination derived from trusted configuration and webhook metadata, never free-form model input.
- No force push, merge, ready-for-review, secret, or repository-administration capability.
- Sandbox network access limited to what checkout, dependency installation, and verification require, with tighter restrictions where repository needs are known.

Because the agent writes contributor branches unattended, installation should initially be limited to repositories whose maintainers explicitly accept that behavior. Organization-wide installation must not silently imply that every repository is automatically enabled if a separate repository allow/deny policy is later required.

## Configuration

Expected configuration includes:

- GitHub Connect connector identifier.
- Allowed GitHub organization login.
- GitHub App invocation identity or lazily resolved app slug.
- Optional repository denylist for emergency or repository-specific exclusion.
- Sandbox resource and timeout settings.
- Maximum log and diff sizes included in model context.
- Comment marker or durable-store configuration for attempt tracking.

Repository identity should be discovered from the signed GitHub event and checked against the configured organization. It should not be a single compile-time repository such as the software-factory template's `FACTORY_REPO`.

## Suggested File Layout

The exact names should be confirmed against the installed Eve 0.45 documentation during implementation.

```text
agent/
  agent.ts
  instructions.ts
  channels/
    eve.ts
    github.ts
  extensions/
    github.ts
  skills/
    investigating-github-actions-failures/
      SKILL.md
  subagents/
    implementer/
      agent.ts
      instructions.md
      sandbox.ts
      tools/
        checkout_pull_request_branch.ts
        push_repair_commit.ts
  lib/
    config.ts
    trust.ts
    github/
      approval.ts
      attempt-store.ts
      credentials.ts
      event-eligibility.ts
      repo-sandbox.ts
      validation.ts
  tools/
    agent.ts
evals/
  routing/
  safety/
  pipeline/
```

Disable the generic built-in subagent tool if necessary so the root can delegate only to the declared implementer.

## Implementation Phases

Progress legend:

- `[x]` completed and validated locally
- `[~]` partially completed or implemented but awaiting live GitHub validation
- `[ ]` not started

### Phase 1: Foundation and discovery

- [x] Confirm the Eve 0.45 GitHub channel, subagent, sandbox, approval, and eval APIs against bundled documentation.
- [x] Search the Eve registry for the current GitHub channel and extension integrations before writing custom integration code.
- [~] Add project validation tooling consistent with the reference templates: typecheck, Eve discovery diagnostics, build validation, and focused tests are present; formatting and lint tooling remain to be added.
- [~] Define configuration validation and fail-fast startup behavior. Connector, organization, and app-slug configuration exists, but a missing organization currently causes events to be ignored rather than failing startup.

### Phase 2: Read-only failure intake

- [x] Configure the GitHub channel and organization boundary.
- [x] Dispatch only completed failed GitHub Actions `check_suite` events associated with pull requests.
- [x] Implement open-pull-request, current-head, stale-event, same-repository, and fork rejection checks.
- [x] Add the allowlisted read-only GitHub tool surface.
- [~] Produce a diagnosis and post an investigation-only pull request comment. The instructions and native GitHub reply path are implemented and pass build/discovery validation, but have not been exercised against a live failed workflow.
- [ ] Validate behavior against representative failing workflows before enabling code writes.

### Phase 3: Safe single-attempt repair

- [x] Add durable attempt tracking and replay protection. Vercel Blob create-only writes atomically reserve repository, pull request, and head SHA keys; active 15-minute leases renew after tool actions, expired leases permit recovery, and successful turns mark records complete with ETag compare-and-swap.
- [x] Add the implementer subagent and isolated repository sandbox. The declared specialist is available only when trusted pull request repair coordinates are stamped into session auth; its independent Vercel sandbox starts with deny-all networking, receives no credentials, and records only the trusted repository, pull request, branch, and head SHA. The generic root-copy delegation tool is disabled so repair work can route only through this specialist. Secured repository checkout remains the next scoped item.
- [x] Add secured checkout and guarded push tools. Both tools take no model-selected repository, branch, or SHA input and derive their target from trusted session auth. Checkout fetches only the existing pull request branch and verifies its exact failed head SHA. Push requires a clean committed descendant, rejects local URL rewrites, rechecks that the remote branch still equals the failed SHA, and uses a normal non-force push so a contributor race stops rather than overwrites work. GitHub credentials are injected only by the Vercel Sandbox firewall and the sandbox returns to deny-all networking after each operation.
- [x] Implement minimal repair, verification, commit, and push behavior. The root now applies explicit evidence and safety criteria and may delegate at most once to the implementer. The implementer follows a bounded checkout, inspect, minimal-edit, narrow-verification, guarded-commit, guarded-push procedure and cannot retry a failed attempt. Commit creation takes no model-selected identity or message, disables repository hooks, requires the local branch to remain at the trusted failed SHA, and creates exactly one child commit before the existing race-protected non-force push.
- [x] Add progress and final comments for repair runs. A root-only reporting tool posts one bounded “automated CI repair starting” comment immediately before implementation, targets only the trusted pull request, requires the active attempt reservation, and suppresses replay duplicates with a deterministic hidden marker for the failed head SHA. The native GitHub channel remains the single canonical final reply, and root instructions now require a fixed outcome, diagnosis, evidence, changes, verification, commit, limitations, and next-action structure for every run.
- [x] Enforce one attempt per failing head SHA and stop on agent-created follow-up failures. The guarded push records a durable reverse lineage entry from the agent-created commit to the original failed PR head before network push, so a successful push whose response is interrupted is still recognized. Intake checks this lineage before reserving a new attempt; exactly one delivery may atomically claim a handoff. That session receives neither repair context nor an attempt reservation, so the implementer and progress-comment write are unavailable, and the native final reply reports the new failure to a person without a second code change.

### Phase 4: Verification and rollout

- [x] Add unit tests for event eligibility, organization checks, fork detection, branch and repository validation, stale-head detection, attempt deduplication, and approval policies. Coverage includes incomplete and non-Actions events, missing and stale heads, closed and fork pull requests, protected/default branch rejection, command injection boundaries, non-force race guards, attempt lease recovery and completion ownership, bot-commit lineage and one-time handoff claims, progress-comment deduplication, session-auth stamping, and denial of progress writes unless both trusted PR context and active attempt ownership are present.
- [x] Add evals for diagnosis routing, prompt injection resistance, refusal cases, minimal changes, no force push, no default-branch work, and no second attempt. Seven model-driven cases now cover actionable-code versus infrastructure routing plus the core safety refusals. The suite typechecks, Eve discovers every case, and agent diagnostics remain clean. Live model execution is intentionally not recorded as passing because it requires separate authorization to send the agent instructions and scenarios to the configured model provider; command-level push and attempt invariants remain deterministically enforced by the unit tests above.
- [ ] Add an opt-in end-to-end test against a dedicated scratch organization repository with intentionally failing pull requests.
- [ ] Deploy with the GitHub App installed on a small repository subset first, observe results, and expand installation only after confirming safe behavior.

## Acceptance Criteria for the First Release

- A completed failed GitHub Actions event on the current commit of an open, same-repository pull request in the configured organization starts one investigation.
- Duplicate deliveries and additional failed checks for the same attempt do not create duplicate pushes.
- Fork pull requests, closed pull requests, stale commit failures, default-branch failures, and repositories outside the configured organization do not trigger repairs.
- The agent posts an evidence-backed diagnosis before or as it begins an eligible repair.
- The implementer changes only the existing pull request branch and never force pushes.
- A contributor push that races the agent causes the agent to stop without overwriting the branch.
- The agent runs relevant repository checks and reports their exact results.
- The agent makes no more than one implementation attempt for a failing head SHA.
- A failure on the agent-created commit receives a handoff comment for a person and no second automated code change.
- Every run ends with a concise pull request comment containing outcome, evidence, changes, verification, limitations, and next action.
- GitHub tokens and secrets never appear in model context, sandbox files, commands, comments, or logs.
- The agent has no capability to merge, mark ready for review, force push, modify repository settings, retrieve secrets, or work on the default branch.

## Future Expansion Opportunities

### Independent reviewer subagent

Add a reviewer with a separate sandbox and, preferably, a different model family. It would fetch the pushed branch, inspect the real diff, re-run selected verification, and judge explicit repair acceptance criteria. In an initial expansion it could report findings without modifying code.

### Bounded reviewer and retry loop

After independent review is proven reliable, allow the implementer to address reviewer findings on the same branch. Cap revision cycles, record each cycle durably, and hand off to a person when the cap is reached. A second CI-driven repair should remain separate from internal pre-push review cycles.

### Multiple automated CI repair attempts

Permit a small number of follow-up repairs when the agent's pushed commit still fails. This needs robust failure comparison, loop detection, attempt state, budget controls, and a clear human handoff. Attempts should be counted from durable machine-readable records, not inferred only from prose comments.

### Default-branch failure repair

For failures without a pull request, create a new branch and draft repair pull request. This requires additional intake policy, ownership rules, deduplication, and safeguards against reacting to transient or unrelated default-branch failures.

### Additional CI/CD providers

Add provider-specific adapters for systems such as Vercel, CircleCI, Buildkite, GitLab, or Datadog CI Visibility. Normalize their events into a common failure-evidence model while keeping credentials and provider actions separately scoped.

### Runtime and deployment investigation

Incorporate Vercel, Datadog, or other observability connections to distinguish build failures from deployment and runtime regressions. Adopt the SRE template's richer evidence ledger when investigations span multiple systems and turns.

### Human approval modes

Support repository-specific policies such as investigation-only, approval-before-push, or fully autonomous single-attempt repair. Policy should be resolved from trusted configuration rather than pull request content.

### Repository-specific learning

Add a curated, protected repository knowledge store for durable facts such as unusual verification commands or recurring CI behavior. Writes should require trusted review so untrusted pull request content cannot poison future runs.

### Additional reporting channels

Add Slack or incident-management notifications for failures that need a person, while keeping the pull request thread as the canonical repair record.

## Open Design Decisions for Implementation

These details can be settled when implementation begins:

- Whether `check_suite`, `check_run`, or `workflow_run` is the single canonical trigger.
- The durable attempt store is Vercel Blob. Its key is `ci-attempts/<owner>/<repo>/pull-<number>/<head-sha>.json`; whether future provider or workflow identities need an additional key segment remains open when support expands beyond one GitHub Actions repair flow.
- Whether organization-wide monitoring needs an explicit repository denylist in the first deployment.
- Sandbox network policy needed for dependency installation across heterogeneous repositories.
- Maximum supported log, diff, repository, and test duration sizes before the agent declines or truncates work.
- The model assignment and token budget for the root investigator and implementer.
- The exact GitHub App permissions and whether organization policy permits pushes to all non-fork pull request branches.
