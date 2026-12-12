# Containerisation decision

**Decision: NOT APPLICABLE. No Dockerfile, docker-compose or devcontainer was added.**

This is a deliberate divergence from Aribase recommendation 03 ("docker compose for the
whole app, medium impact") and 06 ("reproducible local environment without external
accounts"). It is re-argued here from first principles rather than inherited, because the
mandate explicitly asked for the question to be reopened.

## What Aribase said

| #   | Recommendation                                                                                                                                                                                                                                                  | Impact claimed |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| 03  | Add docker compose for the whole app                                                                                                                                                                                                                            | medium         |
| 06  | Reproducible local environment without external accounts, because "the backup pipeline and growth-os admin features depend on a live Supabase project and Postgres client, making it hard to run tests on a fresh clone without provisioning external services" | medium         |

## The four reasons it does not apply

### 1. The premise is factually wrong for this repository

`fresh-clone-reproducibility-report.md` records an actual clean-clone run: `npm ci` then
the full suite, with **no `.env` and no external service**, green. The database is PGlite
(in-process WASM); Supabase is mocked at the boundary; every outbound integration is
mocked in its adapter tests. The suites that _do_ need something external need a browser or
`initdb`, neither of which a compose file would provide any more cheaply than CI does.

Aribase reached its conclusion from static signals (`has_dockerfile = false`) applied to a
read-only copy. It did not run the tests, so it could not observe that they run without
provisioning.

### 2. A container would never execute in production

Deployment is Vercel-managed. Vercel builds from the Git repository and runs the output in
its own runtime. A `Dockerfile` in the tree would be dead weight — never built, never run,
never tested, and therefore free to rot into a misleading artifact that future maintainers
believe is load-bearing.

Shipping infrastructure that nothing executes is worse than shipping none: it invites
someone to "fix" it.

### 3. There is nothing to compose

"docker compose for the whole app" implies a multi-service topology. This application is:

- one Next.js process,
- one database, which is either Supabase (managed, external by definition) or PGlite
  (in-process, so not a service),
- no queue, no cache, no sidecar.

A compose file would define a single container and, optionally, a Postgres container that
the local test path does not use. That is a container for the sake of a checkbox.

### 4. It could not be verified in this environment

`docker` is not available in the sandbox used for this work. Any `Dockerfile` or compose
file added would be **unverified** — written, never built, never run. The mandate forbids
exactly this: "Do not ... add artificial ... infrastructure for score optics", and every
other claim in this deliverable set is backed by a command that was actually run. Adding an
unrunnable container definition would be the single unverified artifact in the set.

## What would change the decision

Stated so this is a decision with conditions, not a permanent refusal:

1. **Self-hosting.** If deployment moves off Vercel to a container runtime, a Dockerfile
   becomes necessary and should be added _with_ a CI job that builds it and runs the suite
   inside it.
2. **Multi-service topology.** If a queue, worker or sidecar is introduced, compose earns
   its place for local orchestration.
3. **A contributor environment that genuinely cannot be reproduced** by `npm ci` alone.

None of these is true today.

## What was done instead

The _goal_ behind recommendations 03 and 06 — a reproducible local environment — was met
without a container:

| Goal                                | Solution implemented                                                                        |
| ----------------------------------- | ------------------------------------------------------------------------------------------- |
| Run tests with no external accounts | Already true; now _proven_ by a clean-clone run and documented                              |
| Configure a fresh clone             | 28 previously undocumented variables added to `.env.example`, guarded by `test:env-example` |
| Know the environment works          | `test:coverage`, `test:migrations`, `test:permission-matrix` all run in-process             |
| Avoid "works on my machine"         | Lockfile committed, `npm ci` in CI, Node 22 pinned in the workflow                          |

## Standing note

This decision was already recorded once in this project and is re-affirmed here with fresh
evidence. If it is ever reversed, it must be reversed on the evidence in "What would change
the decision" — not by adding a Dockerfile to move a score.
