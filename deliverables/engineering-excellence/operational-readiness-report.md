# Operational readiness report

## Verified facts

| Property                             | Value                                                | Source                                             |
| ------------------------------------ | ---------------------------------------------------- | -------------------------------------------------- |
| Configuration surface                | 47 environment variables, all documented             | `.env.example` + `test:env-example`                |
| Fail-closed configuration            | yes — refuses to start on an ambiguous Supabase pair | `test:supabase-config`                             |
| Runtime secrets in the client bundle | none; service key is `server-only`                   | build-time condition                               |
| Deployment target                    | Vercel (Git-integrated)                              | `vercel` tooling, `.vercel` ignored                |
| Node version                         | 22, pinned in CI                                     | `verify.yml`                                       |
| `engines` field                      | **absent**                                           | `package.json`                                     |
| Health endpoint                      | **none**                                             | `app/api/` contains only `analytics` and `enquiry` |
| Structured logging                   | none; 5 `console.warn` calls                         | `grep`                                             |
| Error tracking                       | none configured                                      | —                                                  |
| Scheduled backup                     | **disabled**                                         | `backup.yml` is dispatch-only                      |
| Rollback procedure                   | documented?                                          | **no**                                             |

## Configuration

`.env.example` went from 19 documented variables to **47**, covering:

- the Supabase pair (integration-managed and manual fallback),
- Brevo, OpenAI, Hunter, Gmail OAuth,
- the full `BACKUP_*` and `RESTORE_EXPECT_*` surface (28 variables that were entirely
  undocumented),
- local verification tooling (`LOCAL_BASE_URL`, browser selectors, output paths).

Each entry carries a comment saying what it is and whether it is server-only. The guard
`test:env-example` fails the build when a variable the code reads is undocumented.

Why this mattered: before the fix, a fresh clone following `.env.example` could not
configure the backup pipeline at all — every `BACKUP_*` variable was invisible. The
pipeline would have failed at runtime, on the one path where failure is most expensive.

### Fail-closed configuration selection

`lib/supabase-auth-config.ts` refuses to choose when the environment is ambiguous, rather
than silently picking one key. This is asserted by `test:supabase-config`, which also
verifies the request headers that result. A misconfigured deployment fails loudly at
startup instead of half-working with the wrong credentials.

## Findings

### O-01 — No health endpoint. **P3, open.**

There is no route that reports liveness. On Vercel this is largely covered by the platform's
own probes, but there is no way to ask the application "are your dependencies reachable?"
The closest thing is the admin settings page, which renders booleans for configured
services — a page for a human, not a probe.

**Recommendation:** a `/api/health` returning dependency status, unauthenticated but
revealing nothing beyond up/down.

### O-02 — No error tracking or structured logging. **P3, open.**

Five `console.warn` calls and no central sink. An exception in production is visible only in
Vercel's platform logs, and cannot be alerted on. The code is careful — analytics explicitly
never breaks a page, and there is no `console.error` left in application code — but
carefulness is not observability.

### O-03 — No documented rollback procedure. **P2, open.**

Deployment is continuous from `main` via Vercel, and Vercel supports instant rollback to a
previous deployment. That mechanism exists but is **not documented anywhere in the
repository**, and no one has written down what to do about migrations that have already run
forward.

This is a genuine P2: a rollback that reverts code while leaving a forward-only migration
applied can produce an application that does not match its schema. The correct procedure —
and whether any migration is safe to be live without its code — needs to be written down
before it is needed.

Not fixed here because writing a rollback runbook requires a decision about the production
deployment model that the owner should make, not an agent.

### O-04 — Backup schedule disabled. **P2, owner decision.**

`backup.yml`'s schedule was suspended by the owner on 2026-12-01; only `workflow_dispatch`
remains. Consequence: no automated backup runs. See `backup-and-recovery-report.md` (B-02).

### O-05 — No `engines` / `.nvmrc`. **P4, open.**

Node 22 is pinned in CI. A developer on Node 18 would get a confusing failure rather than a
clear one.

### O-06 — No rate limiting at the edge, verified. **P3, requires investigation.**

See `security-assessment.md` S-04. Platform configuration, not repository code.

## Operational risk ranking

| Risk                                      | Likelihood | Impact       | Mitigation today                                                          |
| ----------------------------------------- | ---------- | ------------ | ------------------------------------------------------------------------- |
| Database lost with no recent backup       | low        | catastrophic | **none** — no scheduled backup, no restore ever tested against production |
| A bad deploy cannot be rolled back safely | medium     | high         | platform rollback exists, undocumented, migration implications unstated   |
| A production error goes unnoticed         | medium     | medium       | Vercel logs only                                                          |
| Misconfiguration at deploy                | low        | medium       | fail-closed selection                                                     |
| Dependency CVE                            | low        | medium       | audit + Dependabot (new)                                                  |
| Admin route exposed                       | very low   | catastrophic | three-layer gate, verified                                                |

## What the repository does well operationally

- **Fail-closed configuration.** The single most valuable operational property: it fails at
  startup rather than at 3 a.m.
- **No silent failures in the pipeline.** Backup refuses 12 classes of bad input.
- **Deterministic database.** 22 migrations reproduce the same 34 tables and 79 indexes.
- **Honest skips.** Suites that need external services skip with a documented reason and a
  distinct exit code, rather than reporting a false pass.
- **A guard against the class of defect that just bit it.** `test:env-example` exists
  because documentation drift caused a real configuration gap.

## Recommendation order

1. Write the rollback runbook, including the migration story. (highest operational value)
2. Re-enable the backup schedule, then perform the production restore that closes B-01.
3. Add `/api/health`.
4. Add error tracking.
5. Add `engines` and `.nvmrc`.
