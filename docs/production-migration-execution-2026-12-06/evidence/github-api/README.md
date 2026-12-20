# GitHub REST evidence — pull-request chronology

These files preserve raw GitHub REST response headers and bodies for `GET /pulls/{number}` as
captured during the repository closeout. The `Date` header is the API response/capture time; it is
not the merge time. GitHub's `merged_at` JSON field is UTC (`Z`). The exact response timestamps are:

| PR | API `Date` header | `merged_at` (UTC) | Merge commit | Head SHA |
|---:|---|---|---|---|
| 35 | `Sun, 20 Dec 2026 14:51:00 GMT` | `2026-12-01T23:16:45Z` | `4117046e52624c2abb4993548da0d6a54ddaca6e` | `ccd1e858610d3d662e9b7363283169749769112e` |
| 36 | `Sun, 20 Dec 2026 14:51:01 GMT` | `2026-12-06T20:24:07Z` | `89ae1e5e9578f35aecaba11b8aafb7613e570764` | `79628387b4c19e9e532e7c8a5ba2642d4ceae159` |
| 37 | `Sun, 20 Dec 2026 14:50:05 GMT` | `2026-12-20T01:50:55Z` | `deb1d16fb2d9e7af367cd5662383e27dd4b8544c` | `7bd1777817e97869135a6899dbcbe206f7dc354d` |
| 52 | `Sun, 20 Dec 2026 14:50:05 GMT` | `2026-12-20T12:08:14Z` | `89f3ca2ff0984f61029b2fab432ebb14c3eacf48` | `1bee3e49c6f63d9f67c5d42f388ea830f30b6b27` |

All four responses report `merged=true` and `state=closed`. The API capture headers fall on
2026-12-20, while the report/session date is 2026-12-06. This conflict is preserved as received;
no date was shifted or silently reconciled. Historical report cutoff dates (for example, 2026-12-01
and 2026-12-02) are not timestamps for their publication or for the GitHub merge events.

`pull-35.http` through `pull-52.http` are the unmodified pull-request response payloads (status
line, headers, and JSON body). The adjacent `pull-35-reviews.json` through `pull-37-reviews.json`
are the raw review arrays; each is empty. Targeted issue-comment API queries for PRs #35–#37
returned one Vercel deployment-bot comment per PR and no owner approval comment. These limited
GitHub records show no owner approval in those endpoints; they cannot establish whether a separate
owner authorization exists elsewhere. Raw issue-comment response bodies were not retained; the
comment finding above is the limited query result recorded in the closeout. In particular, PR #37's
merge does not retroactively change the canonical D6 decision recorded as **NOT AUTHORIZED** on
2026-12-06. The pre-merge authorization status remains unverified.

The response bodies include GitHub's original PR descriptions and metadata. Those descriptions
are historical user-authored text and are not current execution or authorization evidence by
themselves. The companion `SHA256SUMS` records checksums for the preserved API files.
