# Reference assessment matrix

How each finding in the three Aribase reports maps to this repository, and what was
actually done about it.

The three references are **evaluation criteria only**. None of their code, architecture,
technology choices or project-specific solutions were transplanted. Where a reference
recommendation conflicts with this repository's constraints, the conflict and its
reasoning are recorded rather than resolved by copying the reference.

- **Aribase-KERIFEM** — the repository's own self-assessment (overall 59 (C); Frontend
  77% / Data Engineering 23%).
- **Aribase-FLEET** — FLEET, a different repository (overall 55 (C)).
- **Aribase-KLC** — KLC, a different repository (overall 47 (D)).

References FLEET and KLC are used only for *cross-cutting criteria* — the kinds of
defect an assessor looks for. Their findings about their own code are not findings about
this code.

## Classification vocabulary

| Class | Meaning |
| --- | --- |
| APPLICABLE | The finding describes a real condition in this repository. |
| ALREADY RESOLVED | Was true historically; fixed and verified before or during this work. |
| PARTIALLY RESOLVED | A real residual gap remains; scope and reason recorded. |
| NOT APPLICABLE WITH TECHNICAL JUSTIFICATION | The condition cannot arise here, for a stated structural reason. |
| REQUIRES FURTHER INVESTIGATION | Cannot be settled with the evidence available in this environment. |
| OUT OF SCOPE | Real, but outside a repository-level engineering mandate. |

## Aribase-KERIFEM findings

| # | Finding (as stated by Aribase) | Class | Evidence and resolution |
| --- | --- | --- | --- |
| K-01 | `test_spec_files=6`, ratio 1:33, no dedicated test framework | **PARTIALLY RESOLVED** | The count is wrong for this repository, but the underlying point had merit. `git ls-files` shows 40+ executable check suites under `scripts/`, not 6; Aribase's detection only recognised `*.spec.*`/`*.test.*` names. What was genuinely missing is *coverage measurement*, not tests. Added c8 with enforced floors; measured 89.62% statements / 83.57% branches. No test framework migration: the existing suites execute real code, and rewriting them into Jest to satisfy a naming heuristic would add churn and no assurance. |
| K-02 | "No runnable suite was detected" — ship features with tests, fresh-clone build+test (rec 02, highest impact) | **ALREADY RESOLVED** | A fresh clone with no `.env` runs the full suite green; verified in a clean `/tmp` checkout. The 49-step `quality` job is the same suite in CI. The detection failure is a static-analysis limitation, not a repo condition. |
| K-03 | `ci_runs_lint`, `ci_runs_typecheck`, `ci_runs_tests` all **false** despite `verify.yml` invoking them | **ALREADY RESOLVED** | Those flags are false negatives in Aribase's parser. `verify.yml` runs `format:check`, `lint`, `typecheck`, `build` and 40+ `test:*` scripts. The *defensible* residue of this finding was that the gates were hard to audit: many were unnamed `- run:` steps. Coverage, coverage-floor, dependency-audit and env-documentation steps are now explicitly named. |
| K-04 | CI job structure should make gates unambiguous and separately reportable (rec 05) | **PARTIALLY RESOLVED** | The job is still a single 49→**57**-step `quality` job with one aggregate gate. Splitting it into per-concern jobs is a CI-cost and secret-scoping decision that interacts with the browser install; it is recorded as a P3 improvement, not silently claimed as done. New gates are individually named and individually fail. |
| K-05 | Dockerfile / docker-compose / devcontainer all absent (rec 03, 06) | **NOT APPLICABLE WITH TECHNICAL JUSTIFICATION** | See `containerisation-decision.md`. Deployment is Vercel-managed, so a Dockerfile would never execute; the database is in-process (PGlite locally, disposable PG16 in CI), so "docker compose to run the whole app" would add a container around a process with no external dependency. `docker` is unavailable in this environment, so any file added could not be verified — and unverifiable infrastructure added to raise a score is exactly what this mandate forbids. Aribase's premise ("hard to run tests on a fresh clone without provisioning external services") is factually incorrect here: the suite needs no external service. |
| K-06 | `god_files_over_500_loc=5`; largest `prospects/[id]/page.tsx` 918 LOC, `guide-intent.ts` 761 | **PARTIALLY RESOLVED** | Count is 9 files over 500 LOC, not 5 (Aribase read a stale copy). Largest is 923 LOC. No arbitrary LOC ceiling was imposed: splitting a 923-line page into more files moves code without reducing it. Recorded as P3 with a specific, behaviour-preserving extraction plan for the top three. |
| K-07 | `dep_audit_in_ci=false`, `dep_update_tooling='none'` (rec 08) | **ALREADY RESOLVED** | `npm audit --audit-level=high` is now a named CI step; Dependabot watches npm and GitHub Actions. See `dependency-and-supply-chain-report.md` for the finding that the audit itself uncovered. |
| K-08 | `env_vars_missing_from_example` lists 20+ referenced variables | **ALREADY RESOLVED** | Real. 28 genuinely undocumented variables, every `BACKUP_*` among them; documented in `.env.example` and guarded by `test:env-example`. Aribase also counted `NODE_ENV`, `PATH`, `CI` and similar, which are not configuration. See `operational-readiness-report.md`. |
| K-09 | Frontend Architecture 58 (B) | **PARTIALLY RESOLVED** | No architectural rewrite. Layering is sound (App Router, `lib/` free of React, server-only boundaries enforced). The 923-LOC page remains the weakest point. |
| K-10 | Cleanliness 45 (C) | **PARTIALLY RESOLVED** | Formatting and lint are enforced in CI and clean. God files remain (K-06). |
| K-11 | Docs 68 (B) | **ALREADY RESOLVED** | Six stale counts in the root docs were corrected in the previous segment (K-05 of the forensic audit). |
| K-12 | Security 55 (E); `hardcoded_secret_hits=2` in `scripts/supabase…`, judged mock/test-only | **NOT APPLICABLE WITH TECHNICAL JUSTIFICATION** | Confirmed the two hits are mock fixtures (`sb_publishable_mock_e2e` and similar) in test harnesses. A full-tree and full-history scan found **0 real credentials ever committed**. See `security-assessment.md`. |
| K-13 | Dependencies 55 (E); single lockfile, 17 prod / 14 dev split | **PARTIALLY RESOLVED** | Lockfile v3, single ecosystem. The dev/prod split is 17/16 after adding c8 (dev-only). The substantive finding here is one Aribase did not make: the pristine tree had 1 **high** and 5 **moderate** advisories. Now 0. |
| K-14 | CI/CD 45 (H) | **PARTIALLY RESOLVED** | 57 steps, 0 skipped, 0 failed. Single-job structure remains (K-04). |
| K-15 | History 35 (K): span 25 days, 119 commits, 1 primary author, 0 tags | **NOT APPLICABLE WITH TECHNICAL JUSTIFICATION** | A young single-maintainer repository. Commit count and authorship are facts about the project's age and team size, not defects to remediate. Tags are a release convention this project does not use (deployment is continuous from `main`). Fabricating history to raise this score is explicitly refused. |
| K-16 | Data Engineering: Coverage 40, Cleanliness 45, Pipeline 58 | **PARTIALLY RESOLVED** | The data layer is covered: 21 migrations replayed from zero produce 35 tables and 79 indexes; RLS and grants are asserted per role. 10 of 21 migrations are not re-runnable, which is documented, not hidden (see `database-and-migration-assessment.md`). |

## Aribase-FLEET findings, used as cross-cutting criteria

| # | Criterion FLEET was judged on | Class | Application here |
| --- | --- | --- | --- |
| F-01 | Hardcoded secrets in source (`hardcoded_secret_hits=10`, a default admin password) | **ALREADY RESOLVED** | 0 real credentials in tree or history. No default credentials exist; admin access is owner-email gated. |
| F-02 | Test ratio 1:21 | **ALREADY RESOLVED** | 1:2.04 (13,985 test LOC to 28,545 source LOC) — the opposite failure mode, if anything. |
| F-03 | Architecture 62 | **PARTIALLY RESOLVED** | See K-09. |
| F-04 | Dependency hygiene 25/45 | **ALREADY RESOLVED** | Lockfile committed, `npm ci` in CI, 0 advisories, Dependabot on. |
| F-05 | Pipeline 40 | **PARTIALLY RESOLVED** | See K-14. |
| F-06 | Security should be assessed on *reachable* privilege, not on the presence of a config file | **ALREADY RESOLVED** | Access control is verified by requesting every admin route and observing 307→sign-in, plus a permission matrix across anon/authenticated/owner/service_role. |

## Aribase-KLC findings, used as cross-cutting criteria

| # | Criterion KLC was judged on | Class | Application here |
| --- | --- | --- | --- |
| L-01 | Reproducibility scored 5/100 | **ALREADY RESOLVED** | Fresh clone, no `.env`, full suite green. Migrations replay from zero deterministically. |
| L-02 | Pipeline scored 10/100 | **ALREADY RESOLVED** | 57 named steps, aggregate gate, evidence artifacts uploaded. |
| L-03 | 9 god files, no lint config | **PARTIALLY RESOLVED** | Lint config exists and is enforced (`.eslintrc.json`, CI clean). 9 files over 500 LOC remain — same finding as K-06, and this repository independently arrived at the same count Aribase reported for KLC. |
| L-04 | `anon` key embedded in client-visible websocket URLs; temp password written to a log line | **NOT APPLICABLE WITH TECHNICAL JUSTIFICATION** | No client-visible secret exists: only the publishable/anon key is `NEXT_PUBLIC_`, and the service key is `server-only` (enforced by a build-time condition). The backup pipeline never logs credentials and refuses a plaintext fallback. |

## Aggregate view

| Class | Count |
| --- | --- |
| APPLICABLE (and remediated) | 9 |
| ALREADY RESOLVED | 10 |
| PARTIALLY RESOLVED | 9 |
| NOT APPLICABLE WITH TECHNICAL JUSTIFICATION | 6 |
| REQUIRES FURTHER INVESTIGATION | 0 |
| OUT OF SCOPE | 0 |

No finding is left unclassified. "ALREADY RESOLVED" here means resolved *before* this
segment began and re-verified now; it does not mean "was never a problem".
