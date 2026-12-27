# Production release authorization guard

## Status

The Vercel project's Ignore Build Step remains enabled at
`node scripts/site/vercel-ignore-build.mjs`. The checked-in owner-merge
authorization change is **not active in production until its follow-up PR is
reviewed and merged**. Until then, production builds remain fail-closed.

The project remains Git-linked to this repository and uses `main` for
production. This mechanism does not create another project, deployment hook,
or pipeline; it does not change Vercel project settings or add an environment
variable.

## Authorization rule

For a Vercel build whose system context is `VERCEL_ENV=production` and
`VERCEL_GIT_COMMIT_REF=main`, the ignore command allows the build only when all
of these checks succeed against GitHub's public API:

1. `VERCEL_GIT_COMMIT_SHA` is a valid full commit SHA.
2. GitHub associates that exact SHA with exactly one pull request in
   `FEMZYKENTLTD/KERIFEM-DIGITAL-VENTURES`, based on `main` and from a branch
   in the same repository. The PR's `merge_commit_sha` must equal the Vercel
   deployment SHA.
3. The pull request is closed and merged, and `merged_by.login` is exactly
   `FEMZYKENTLTD` (case-insensitive).
4. The latest run of each required PR-head check is completed successfully:
   `quality`, `gate-a (16)`, `gate-a (17)`, and `Vercel Preview Comments`.
   The combined commit status must also be `success` and contain a successful
   `Vercel` context.

The owner's GitHub merge is the explicit release authorization. The immutable
PR/merge metadata and the Vercel build log make the decision auditable. Preview
builds continue without contacting GitHub. Missing or malformed metadata,
non-green checks, GitHub API errors, timeouts, and rate limits all fail closed:
Vercel's Ignore Build Step returns exit code `0` and skips the production build.

## Safety boundaries and limitations

- The Ignore Build Step stays configured; this is not a bypass, Force Promote,
  manual redeploy, or an out-of-band production deployment.
- No GitHub token or other secret is stored in Vercel. The repository is public,
  so the guard reads public PR/check metadata over HTTPS. If GitHub is
  unavailable or rate-limited, production remains blocked.
- The guard authorizes a commit only after the owner has merged its PR to
  `main`; a direct push without an associated merged PR is rejected.
- GitHub's merged-PR record is durable, not an atomic one-use nonce. A later
  re-run of the same approved commit is not cryptographically consumed by this
  script. Vercel's separate manual Redeploy/Force Promote capabilities must
  remain restricted and are not part of this release procedure.
- The owner must review and merge the follow-up PR containing this guard before
  a new normal Git-linked `main` build can use the authorization rule. This
  report does not claim that such a build has reached `READY` or `PROMOTED`.

## Verification

`npm run test:vercel-ignore-build` exercises the pass and fail paths with mocked
GitHub API responses and verifies the existing `vercel.json` command. In this
sandbox, direct Node `fetch` to `api.github.com` failed at the network layer, so
the guard's public-API path was not integration-tested here; the script fails
closed on that condition. These unit tests do not substitute for a production
Vercel deployment. The first post-merge production attempt must still be
verified from Vercel's actual `READY`/`PROMOTED` state, commit SHA, and canonical
domain alias.

## Historical working-tree notes

`docs/vercel-production-deployment-guard.md` and
`docs/production-release-and-browser-qa-2026-12-06.md` are older, untracked
investigation snapshots. The latter contains a one-time Ignore Build Step
bypass proposal for a different commit. Neither file is authorization for this
release; do not clear or bypass the project's Ignore Build Step. This document
and the reviewed owner-merge guard are the current procedure.
