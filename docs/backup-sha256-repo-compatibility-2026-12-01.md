# GitHub Releases destination — SHA-256 repository compatibility findings

**Date:** 2026-12-01 · **Question from the owner:** the backup repository is intended to use SHA-256 Git object hashing — is that compatible with the GitHub Releases API workflow and the relevant GitHub tooling? **Do not assume.**

**Answer: No — GitHub does not generally support SHA-256 object-format repositories today, and nothing about our backup design depends on the repository's object format. Use the standard format; backup integrity is unaffected.**

## What is verified vs assumed

| Fact                                                                                                                                                | Evidence                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Git supports SHA-256 object format locally since 2.29 (experimental), non-experimental since 2.42 (2023)                                            | GitHub Blog: Git 2.29 [1], Git 2.45 [2] (preliminary SHA-1↔SHA-256 interop); Phoronix/Git 2.42 [3]; local check `git rev-parse --show-object-format` prints `sha256` (git 2.39.5)                                                                                                                             |
| Git 3.0 (unreleased) will default new repos to SHA-256 + reftable                                                                                   | GitHub Blog: highlights from Git 2.51/2.52 [4][5]; breakdown of 3.0 changes and preconditions ("forges ready") [6]                                                                                                                                                                                            |
| **GitHub does not host SHA-256 repositories** (no creation option in UI/REST; no docs; push refused — server must advertise `object-format=sha256`) | GitHub's own Git-2.29 note: "no major providers (including GitHub) support hosting SHA-256-enabled repositories" [1]; independent assessments, Oct 2026 [7][8]; docs search for "sha256" contains zero repository-object-format hosting docs — only SSH fingerprints/attestation digests [9]                  |
| GitHub may have a **private preview** (single-source claim, unverified, no GA, no docs)                                                             | Marc Pope, Oct 2026 [10]; Git 3.0 flips default only in/after 2027 [6][10]                                                                                                                                                                                                                                    |
| GitLab hosts SHA-256 repos (since 2024); Forgejo fully; local/self-hosted forges OK                                                                 | [7][8][10]                                                                                                                                                                                                                                                                                                    |
| The GitHub **REST API has no `object_format` parameter** for repository creation; no UI toggle exists in the docs                                   | REST docs, repository creation endpoints [11]                                                                                                                                                                                                                                                                 |
| **Our backup pipeline never touches git object hashing**                                                                                            | code review of `scripts/backup/*.mjs` + `.github/workflows/backup.yml`: release + asset management over `api.github.com`/`uploads.github.com` only; no clone/push/commit; assets addressed by numeric IDs; integrity = SHA-256 sidecar + in-manifest per-file SHA-256 + decrypt round-trip — never a git hash |

## Consequences for the intended `FEMZYKENTLTD/kerifem-backups` repository

1. **It cannot be created as a SHA-256 object-format repository on GitHub today** — not via UI, not via REST API, not via the workflow. `git push` of a SHA-256 repo to GitHub would be refused (object-format capability not advertised).
2. **This does not weaken backup integrity in any way.** Backup authenticity/integrity comes from: AES-256-GCM encryption with a mandatory 32-byte key (wrong key/tamper ⇒ decrypt throws), SHA-256 of the plaintext bundle and of every file inside the manifest, SHA-256 sidecar for the artifact, read-back verification after upload, and the F9 repository-visibility gate. Git's object format guards source-code history; the backup repo holds no source history — only release assets addressed by API ID.
3. **GitHub's SHA-1 repositories are protected against the known collision attacks** — Git detects known-colliding object pairs on push (SHAttered defenses), so a standard-format artifacts repo is not exposed to practical forgery of stored objects [1]. Release asset downloads are additionally integrity-checked by our own SHA-256 on read-back, independent of transport.
4. **Zero code changes are required** if/when GitHub GA-launches SHA-256 hosting: the pipeline uses the Releases REST surface only; nothing references object hashes. Creating the repo in standard format now vs SHA-256 later changes nothing in the code, the tests, or the F9 gate.

## Recommendation (owner decision, no action taken)

- **Recommended:** create `kerifem-backups` in the **standard format** GitHub hosts today (exactly as Part 1 of the provisioning guide describes). Document, in the repo description and ops notes, that backup integrity is provided by AES-256-GCM + SHA-256 verification — _by design_, not by git hashing.
- **Alternative 1 (GitHub private preview):** if the org has access to a SHA-256 preview program, enquire via GitHub support; the backup flow works unchanged if it materialises. Outside this session's scope; do not request preview access as part of this work.
- **Alternative 2 (different host):** if SHA-256 object-format hosting is a hard requirement, a self-hosted forge (Forgejo/Gitea — full support) or GitLab (experimental since 2024) would be required. That is a **destination change**, not a setting: it re-opens the destination decision, the F9 gate is GitHub-specific, and the R2/B2 class of trade-offs applies. New owner approval required; nothing here implements it.
- **Do not** attempt to work around this by mirroring the backup "repo" into git history, committing artifacts, or forcing local SHA-256 init — all add fragility and weaken the release-asset model without improving any security property (integrity is already cryptographic, independent, and verified).

## Explicit non-actions

No repository has been created, no preview/feature access has been requested, no destination has changed, no code has been weakened or bypassed. The provisioning guide (Part 1) will state the standard-format fact and link this document.

## References

1. [GitHub Blog — Highlights from Git 2.29 (experimental SHA-256; no major providers hosting at the time)](https://github.blog/2020-10-19-git-2-29-released/)
2. [GitHub Blog — Highlights from Git 2.45 (preliminary SHA-1↔SHA-256 interoperability, experimental)](https://github.blog/open-source/git/highlights-from-git-2-45/)
3. [Phoronix — Git 2.42 (SHA-256 no longer experimental; no interoperability yet)](https://www.phoronix.com/news/Git-2.42-Released)
4. [GitHub Blog — Highlights from Git 2.51 (Git 3.0 will use SHA-256 default; reftable)](https://github.blog/open-source/git/highlights-from-git-2-51/)
5. [GitHub Blog — Highlights from Git 2.52 (interoperability groundwork)](https://github.blog/open-source/git/highlights-from-git-2-52/)
6. [safeguard.sh — Git SHA-256 Transition in 2026 (Git 3.0 preconditions; server capability advertisement)](https://safeguard.sh/resources/blog/git-sha-256-transition-2026-readiness-data)
7. [elsolitario.org — SHA-256 in Git: What Changes and How to Test It Today (GitHub/GitLab do not host SHA-256 repos)](https://elsolitario.org/en/2026/10/02/sha-256-in-git-what-changes-and-how-to-test-it/)
8. [byteiota.com — Git 3.0: SHA-256 Default, Rust Required, reftable Ships (GitHub does not support SHA-256 repositories; no announced timeline)](https://byteiota.com/git-3-0-sha-256-default-rust-required-reftable-ships/)
9. [GitHub Docs — search "sha256" (zero repository object-format hosting docs; only SSH/attestations/webhook digests)](https://docs.github.com/en/search?q=sha256)
10. [marcpope.com — Git 3.0 flips the default to SHA-256 in April 2027, and GitHub still can't take a push (private preview claim; GitLab/Forgejo status)](https://www.marcpope.com/blog/git-3-0-flips-the-default-to-sha-256-in-april-2027-and-github-still-can-t-take-a-push)
11. [GitHub Docs — REST API endpoints for repositories (repository creation parameters; no object_format; API version 2026-03-10)](https://docs.github.com/en/rest/repos/repos?apiVersion=2026-03-10#create-a-repository-for-the-authenticated-user)
