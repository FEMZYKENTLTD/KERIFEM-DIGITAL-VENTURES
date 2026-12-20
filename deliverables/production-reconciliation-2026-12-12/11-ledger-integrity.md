# 11 — Ledger integrity: what the mismatch actually is, and what it is not

**Date:** 2026-12-06 · Item 5 of the pre-approval verification phase.
**Scope:** documentation and read-only verification only. **Nothing was repaired, renumbered,
inserted, deleted, or applied.** No production state changed.

Provenance classes as elsewhere in this series: **VERIFIED LIVE** (read from project
`enhvqlqsuulfjyvmqxxv`, read-only), **VERIFIED IN ISOLATED TEST**, **REPOSITORY-VERIFIED**,
**UNVERIFIED**, **BLOCKED**.

---

## 1. Why this document exists when two others already cover the topic

Two prior documents describe parts of the mismatch:

- `deliverables/15-migration-history-version-mismatch-2026-12-06.md` — establishes that 9 of
  12 shared migrations carry **different version strings** in production than in the repository,
  and that 5 production entries have **no repository file**.
- `deliverables/production-reconciliation-2026-12-12/08-migration-reconciliation.md` — establishes
  the origin of the five enquiry entries, the four competing definitions of `enquiries`, and the
  repository-level fix.

Neither answers the question that actually governs the restore path: **does the repository file
contain the same statements that production recorded?** Version equality is bookkeeping and
name equality is suggestive; only statement equality tells you whether replaying the repository
reconstructs production.

That question had never been answered. It is answered below, and the answer changes one
previous conclusion.

---

## 2. Method

Production `supabase_migrations.schema_migrations.statements` is a **`text[]`**, one element per
migration. For each entry, and for each repository file, the same normalisation was applied on
both sides:

1. strip comments, including **inline trailing** comments (the original stripper only removed
   whole-line comments, which made two identical migrations look different);
2. remove all whitespace;
3. lowercase;
4. drop `begin;` / `commit;`;
5. concatenate, then MD5.

Then production was matched to the repository **by migration name** and the MD5s compared.

**The normalisation was iterated three times before the comparison was trustworthy.** Each
version produced a false difference:

| Attempt | Both sides normalised the same way?                                                                                                       | False result          |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| 1       | no — SQL side applied the inline-comment regex to the file _and_ the stored text, but the repo script applied it only outside `$$` blocks | 5 migrations "differ" |
| 2       | no — SQL side did not lowercase                                                                                                           | 4 migrations "differ" |
| 3       | **yes**                                                                                                                                   | 1 migration differs   |

This is the same comparator trap recorded earlier in this programme: **normalise both sides
with the same function**. A difference that only exists in the comparator is not a difference.

---

## 3. Result — VERIFIED LIVE

Production ledger: **17 entries**. Repository: **23 migration files**.

| Migration                           | Production version | Repository version | Version | **Statement content**                           |
| ----------------------------------- | ------------------ | ------------------ | ------- | ----------------------------------------------- |
| `create_private_enquiries`          | `20261121150119`   | —                  | no file | **no repository counterpart**                   |
| `enquiry_admin_and_metrics`         | `20261121174336`   | —                  | no file | **no repository counterpart**                   |
| `enquiry_notification_diagnostics`  | `20261122135550`   | —                  | no file | **no repository counterpart**                   |
| `enquiry_workflow_and_recycle_bin`  | `20261123055948`   | —                  | no file | **no repository counterpart**                   |
| `enquiry_metrics_orders_months`     | `20261123060651`   | —                  | no file | **no repository counterpart**                   |
| `growthos_foundation`               | `20261123185421`   | `20261123000000`   | differs | **IDENTICAL**                                   |
| `growthos_intelligence`             | `20261123185452`   | `20261123010000`   | differs | **IDENTICAL**                                   |
| `growthos_csv_import`               | `20261123185503`   | `20261123020000`   | differs | **IDENTICAL**                                   |
| `growthos_function_privileges`      | `20261123185719`   | `20261123030000`   | differs | **IDENTICAL**                                   |
| `growthos_restrict_service_role`    | `20261123190625`   | `20261123040000`   | differs | **IDENTICAL**                                   |
| `growthos_delete_prospect`          | `20261123222646`   | `20261123050000`   | differs | **IDENTICAL**                                   |
| `growthos_gmail_connection`         | `20261128164319`   | `20261128164319`   | match   | **DIFFERS in text, EQUIVALENT in catalog** (§4) |
| `growthos_hunter_discovery_limiter` | `20261128182200`   | `20261128182200`   | match   | **IDENTICAL**                                   |
| `growthos_hunter_contacts`          | `20261128184655`   | `20261128184655`   | match   | **IDENTICAL**                                   |
| `growthos_campaigns`                | `20261128194439`   | `20261128090000`   | differs | **IDENTICAL**                                   |
| `site_analytics`                    | `20261130173227`   | `20261130000000`   | differs | **IDENTICAL**                                   |
| `growthos_lifecycle`                | `20261130173246`   | `20261130000001`   | differs | **IDENTICAL**                                   |

**11 of 12 shared migrations are text-identical, and the twelfth is catalog-equivalent.** All 9
version-mismatched GrowthOS migrations are byte-identical to their production counterparts once
normalised. The mismatch is therefore **purely a version-label mismatch** for those nine —
production recorded application times (`20261123185421`), the repository uses authored times
(`20261123000000`). The statements that ran and the statements in the repository are the same
statements.

This confirms and strengthens the inference in doc 07 §2: a branch replay would reproduce the
GrowthOS layer exactly. It would still fail, because of the five entries in row 1 — and for a
reason unrelated to versioning.

---

## 4. The one text difference — `growthos_gmail_connection` — and why it is not a defect

Same version (`20261128164319`) on both sides, **different normalised SQL text**. It is the only
entry in the ledger where an identical version coincides with differing text, and it is the one
case where text comparison is not the right instrument.

**My first reading of this was wrong, and the way it was wrong is the useful part.**

Counting keyword occurrences gave: repository `revoke` = 4, production `revoke` = 3; repository
`grant` = 2, production `grant` = 1. That looks like the repository carrying a privilege change
production never recorded — `revoke all on sequence ..._audit_id_seq`. It is not.

- Production's stored SQL **does** mention `growth_gmail_connection_audit_id_seq` (verified:
  one occurrence). The sequence revoke is present on both sides.
- A single `revoke`/`grant` statement can name **several targets at once**. Production consolidates
  all three functions into one multi-target `REVOKE`/`GRANT`; the repository groups
  `growth_gmail_status`'s privileges after that function's own definition.

So the keyword count differs while the **set of privileges granted is identical**. Counting
`revoke`/`grant` keywords counts _statements_, not _privileges_, and two correct SQL texts can
differ in statement count for the same reason they differ in whitespace.

**The difference was already settled properly, before this document.** An earlier verification
executed **both variants** — the repository file and the production-stored SQL — against identical
fresh databases built from the preceding migrations, then compared `pg_get_functiondef` and
`pg_proc.proacl` for `growth_connect_gmail`, `growth_disconnect_gmail` and `growth_gmail_status`:

```
acl_equal: true     definition_equal: true
reason_for_text_difference: "Production stores a consolidated multi-target REVOKE/GRANT
  covering all three functions; the repository file groups growth_gmail_status privileges
  after its own definition. Same privileges, same bodies, different statement grouping."
```

Recorded in `evidence/production-ledger-sql-2026-12-12.json` and enforced by
`test:ledger-integrity`'s sibling `ledger-sql-equivalence`. **Catalog state is identical.**

**Corrected conclusion:** there is **no content divergence in the ledger at all.** All 12 shared
migrations are equivalent — 11 text-identical, 1 catalog-equivalent with different statement
grouping. The ledger's only defects are the five missing entries and the nine version labels.

**This retracts the claim made in the first draft of this document** that
`growthos_gmail_connection` was "a real content divergence" in which "the repository is stricter
than production". It was a comparator artefact of exactly the kind this programme has hit
repeatedly: the wrong unit of comparison. Previously the unit was whitespace, then comment
stripping, then letter case; here it was _statements instead of privileges_.

## 5. What the five enquiry entries mean for restore

The five enquiry entries have **no repository counterpart** — confirmed above and by reading the
repository directly (no file matches by name or by content). Their statements are preserved
verbatim in `evidence/production-only-entries-2026-12-12.json` and their _effects_ are captured
by `supabase/migrations/20261121000000_enquiries_baseline.sql`.

This is the distinction the programme has kept separate throughout, restated because it is the
one most easily lost:

| Activity                  | What it means here                                   | Status                                                                                                                                                               |
| ------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Schema reconstruction** | Building the enquiry layer from the repository       | **DONE** — `20261121000000_enquiries_baseline.sql` is the single definition; verified by `test:production-fidelity` (6/6) and `test:base-schema-single-source` (6/6) |
| **Migration replay**      | Executing the ledger's recorded statements in order  | **NOT DONE, NOT PROPOSED** — would require the five unavailable originals                                                                                            |
| **Ledger reconciliation** | Making `schema_migrations` agree with the repository | **BLOCKED — owner decision.** `supabase migration repair` has never been run and must not be                                                                         |

The repository is not required to hold the five originals. It is required to _reconstruct their
effect_, which it now does. The ledger will forever disagree about _how_ the enquiry layer
arrived; that is a historical fact, not a defect to be papered over.

---

## 6. Ledger integrity verdict

| Property                                                     | Status                                                                                       |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Ledger rows modified, inserted, or deleted by this work      | **None.** 17 entries before and after.                                                       |
| `supabase migration repair` executed                         | **Never.**                                                                                   |
| Repository files renumbered to match production              | **Never.**                                                                                   |
| Repository files renumbered to match each other              | **Never.**                                                                                   |
| Migrations invented to make counts agree                     | **None.** The five entries are individually documented, not synthesised.                     |
| Ledger rows that cannot be reconstructed from the repository | **5** (the enquiry era), effects captured by one baseline migration                          |
| Version-label mismatches                                     | **9**, all statement-identical                                                               |
| Real content divergences                                     | **0** (§4: the gmail text difference is statement grouping; `acl_equal = true` by execution) |

The ledger is now **fully characterised**: every one of the 17 production entries has been
compared to the repository by content, not merely by name or version. 11 are text-identical, 1 is
catalog-equivalent, 5 have no file (effects reconstructed). **No entry diverges in effect.**

**Nothing further can be established about the ledger from read-only access.** What remains is a
decision, not an investigation.

---

## 7. Decision required from the owner

1. **Accept the characterised mismatch** (recommended). The GrowthOS layer is provably
   equivalent — 11 text-identical, 1 catalog-equivalent; the enquiry layer is reconstructed from
   one baseline. No ledger action.
2. **Repair the ledger** — `migration repair` against the nine version mismatches. **Not
   recommended:** it marks unverified statements as applied without verifying them, and the
   evidence now shows the statements _are_ already equivalent, so repair would buy bookkeeping
   at the cost of an irreversible history write.
3. **Renumber repository files** to production versions. Would make version labels agree. Must be
   one reviewed commit before any deployment, and is irreversible in a shared branch.
4. **Re-baseline onto a new project.** Highest effort, highest confidence, and the only option
   that produces a ledger the repository alone can explain.

**Recommendation:** option 1 — accept the characterised mismatch and make no ledger changes.
The version labels disagree; the statements do not. `growthos_gmail_connection` needs no
decision at all, because its catalog state is already identical, and "aligning" the text would
be work done to satisfy a comparator rather than a database.

Any option that writes to the ledger (`migration repair`, renumbering, history rewrites) remains
**BLOCKED** pending explicit written authorisation.
