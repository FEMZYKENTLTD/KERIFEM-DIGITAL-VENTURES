# KERIFEM DIGITAL VENTURES — CI/CD and Release Protection Plan

**Generated:** 2026-12-02 (UTC) · Historical Workstream F snapshot.

> This recommendation was written before the later D1/D8 authorization and migration execution record. Any “migrations not applied” statements below describe the 2026-12-02 cutoff, not current status. Use `docs/production-migration-execution-2026-12-06.md` for current ledger and verification. **No project settings, workflow permissions, or deployment configuration were changed by this report.** It is not a current approval.

---

## 1. Vercel deployment-trigger findings (verified)

| Question                                                          | Finding                                                                                     | Evidence                                          |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `vercel.json` present?                                            | **No**                                                                                      | `[SRC: grep repo — no vercel.json]`               |
| `.vercelignore` present?                                          | **No**                                                                                      | `[SRC]`                                           |
| `ignoreCommand` / `commandForIgnoringBuildStep` anywhere?         | **No**                                                                                      | `[SRC: repo + package.json grep]`                 |
| `commandForIgnoringBuildStep` on observed production deployments? | **`null` on every recent production deployment** (`4117046`, `aa2f2e9`, earlier)            | `[PROD-RO: vercel connector deployment metadata]` |
| Consequence of merging to `main`?                                 | **Push to `main` = automatic production build + promotion**; not ignored, not build-skipped | `[PROD-RO + SRC]`                                 |

**PR #36 implications:** PR #36 itself adds **no runtime surface** (docs/guide rewrite). Merging it = push to `main` = automatic production no-op rebuild + promotion. It would rebuild identical output. It must stay **open and unmerged** until the owner accepts that consequence (decision H).

---

## 2. Available release-protection controls (evaluated, not applied)

| Control                                                                                                  | Applicability                                                   | Limitation                                                                                 |
| -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Vercel ignored-build (`ignoreCommand` in `vercel.json` or `commandForIgnoringBuildStep` project setting) | Would skip builds for doc-only changes                          | Not present; adding `vercel.json` = project-settings change (out of scope this assignment) |
| Vercel branch protection / deploy approvals                                                              | Can require approval before production promotion                | Vercel project setting — out of scope; requires owner action in Vercel dashboard           |
| GitHub branch protection (require PR review, status checks, restrict merges)                             | Can block direct pushes to `main`; require PR checks green      | Repo setting — out of scope; requires owner action in GitHub                               |
| GitHub `verify.yml` CI gate                                                                              | `quality` job + `test:backup` blocking; green in CI 46752523904 | CI green ≠ production-safe (migrations not applied)                                        |
| `backup.yml` `workflow_dispatch` only (cron suspended)                                                   | Prevents scheduled backup runs                                  | Already in place (`df5fee8`)                                                               |

---

## 3. Recommended release-protection architecture (not implemented)

1. **Keep PR #36 open and unmerged** until owner accepts automatic production rebuild (decision H).
2. **Add Vercel production deploy approval** (project setting) so any merge to `main` requires explicit promotion — protects against accidental production rebuilds from doc-only PRs.
3. **GitHub branch protection on `main`:** require pull-request reviews + required status checks (`verify.yml` `quality` job) before merge; restrict who can push to `main`.
4. **Separate preview validation from production release:** CI `verify.yml` validates preview; production promotion remains a separate owner-gated step (Vercel) — do not conflate "CI green" with "production promoted".
5. **Do not merge migration code without applied migrations:** PR #35 code (tasks, documents, lifecycle policies) merged without 000001–000004 ships broken/empty surfaces — the deployment must be gated on migration application, not just CI.

---

## 4. PR #36 exactly (workstream H)

- **Status:** Open / unmerged / clean on GitHub (`https://github.com/FEMZYKENTLTD/KERIFEM-DIGITAL-VENTURES/pull/36`). **Not present in this local tree** (local HEAD `a707f8f` = merge PR #31; PR #36 commits `2e72d3a`+`a0ae1e3` exist only on GitHub).
- **File scope:** docs (`docs/backup-provisioning-guide-2026-12-01.md` Part-1 verification rewrite) — the local uncommitted copy is the canonical one, intentionally uncommitted to preserve PR #36's 2-commit boundary (`2e72d3a` + `a0ae1e3`).
- **CI:** Verify SUCCESS (prior session).
- **Deployment implication:** Merge → push to `main` → automatic production no-op rebuild + promotion (no ignore mechanism). PR #36 adds no runtime surface.
- **Recommendation:** Keep open; merge only when owner accepts automatic production promotion. Do not merge to make CI green.
