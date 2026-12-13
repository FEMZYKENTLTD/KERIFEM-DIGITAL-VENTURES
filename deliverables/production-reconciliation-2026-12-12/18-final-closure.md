# Final technical closure — B1–B4, 2026-12-06

Scope: closing the four backup/restore blockers, plus the review items raised against the
remediation report. C1 is deliberately excluded and remains open (§5).

**No production DDL, DML, grants, migrations, backup creation, data transfer, credential
change, deployment or merge was performed. Production investigation was read-only.**

---

## 1. B1–B4 verified fixes

### 1.1 The finding that decided the method

The previous phase reported 21/21 suites green **while B1, B2 and B3 were live**. They were
green because every assertion compared the restored database _to the source_, and "can the
restored database accept a write?" was never asked. A test that has never been shown to fail on
the defect it claims to cover is evidence of nothing.

Every fix below is therefore paired with a mutant that reverts it and **must** turn its suite
red. `npm run test:mutation-b1-b4` runs those mutants against a disposable copy of the
repository (never the working tree) and currently reports **9 mutants, 9 killed, 0 survivors**.

### 1.2 The fixes

| ID  | Defect                                                                                                                                                                                             | Fix                                                                                                                                                                                         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | Sequence state never captured or restored. A restored table held rows 1..N while its sequence pointed at 1, so the **first application insert after a restore failed on a duplicate primary key.** | Capture records `last_value`, `is_called`, increment/start/min/max/cycle and the owning column. Restore runs **after** rows and never lowers the mark.                                      |
| B1b | Identity columns were reconciled by `drop identity` + `default nextval(...)`. Working ids, **changed contract.**                                                                                   | Step 3b keeps the identity and reconciles the _name_: identity sequences are not pre-created, and `alter sequence ... rename` (which preserves the identity link) adopts the captured name. |
| B2  | `replayData` claimed a transaction it never opened.                                                                                                                                                | Real `begin`/`commit`/`rollback`, plus `replayRestore`, which puts structure + rows + sequence state in **one** transaction.                                                                |
| B3  | A trigger that could not be re-enabled was logged as a warning and the restore reported success. `enable trigger` also flattened all four `tgenabled` states to `O`.                               | Throws `TRIGGER_RESTORE_FAILED`; O/D/R/A captured and restored exactly.                                                                                                                     |
| B4  | The ordering comment documented a foreign-key cycle that does not exist, and the code fell back to name order.                                                                                     | Invented cycle deleted, real graph documented, `FK_CYCLE` thrown.                                                                                                                           |

### 1.3 Identity semantics — the item that needed the most scrutiny

**What the earlier fix did.** `drop identity` converts `attidentity` from `'a'` to `''` and
installs an ordinary `nextval` default. For `generated always as identity` that is a contract
change: PostgreSQL must reject an explicit insert without `OVERRIDING SYSTEM VALUE`, and after
the conversion it accepts it.

Proven directly, before the correction:

```
SOURCE   attidentity=a notnull=true def=null
RESTORED attidentity=  notnull=true def=true nextval('r_id_seq'::regclass)
source:   explicit insert REJECTED -> cannot insert a non-DEFAULT value into column "id"
restored: explicit insert ACCEPTED
```

**Why nothing noticed.** `compareRestore` keyed columns on `name:type:notNull` only — `attidentity`
was never compared. A restore could therefore change the column contract and still pass the
structure check. That comparison now includes `attidentity` and the generated-column flag.

**What it does now.** The identity is declared inline in `CREATE TABLE`, so `attidentity` is
reproduced by construction; identity-owned sequences are _not_ pre-created (which is what caused
PostgreSQL to invent `<name>_seq1`); if a different name was assigned anyway it is renamed, which
was verified to preserve the identity link. Ownership is **asserted** from `pg_depend` rather
than assumed — `alter sequence ... owned by` is refused for identity sequences.

**Verified on real PostgreSQL 17.4, all six production identity columns:**

```
OK   growth_activity                  id|a|true|null|public.growth_activity_id_seq
OK   growth_deletion_audit            id|a|true|null|public.growth_deletion_audit_id_seq
OK   growth_discovery_requests        id|a|true|null|public.growth_discovery_requests_id_seq
OK   growth_gmail_connection_audit    id|a|true|null|public.growth_gmail_connection_audit_id_seq
OK   growth_hunter_contact_requests   id|a|true|null|public.growth_hunter_contact_requests_id_seq
OK   site_analytics_events            id|a|true|null|public.site_analytics_events_id_seq
tables with identity columns mismatched: 0
```

Eight dedicated tests now cover: `attidentity` and the (absent) default expression; an explicit
insert being **rejected**; `OVERRIDING SYSTEM VALUE` being accepted without disturbing the
sequence; ordinary generated inserts continuing from the captured mark; `pg_depend` ownership
(`deptype = 'i'`) with `DROP TABLE` taking the sequence; restored sequence parameters; and a
BIGINT `max_value` surviving exactly.

That last one found a real bug: `max_value` is `bigint`, and `9223372036854775807` round-trips
through a JavaScript `Number` as `9223372036854776000`, which is out of range. Every identity
column failed the drill with _"value out of range for type bigint"_ until those fields were
captured as text. Values are now emitted only after an `/^-?\d+$/` check.

### 1.4 Transaction boundaries across the complete restore

`replayData` being atomic was not enough: structure committed, rows committed, and a failure in
sequence restoration left a complete copy of the data with unusable sequence state, reported
only as an exception. `replayRestore` now runs all three steps in one transaction.

Two defects were found while building this:

- **Structure replay poisoned its own transaction.** It records a failing statement in `skipped`
  and continues — correct outside a transaction, but inside one PostgreSQL aborts everything
  after the first error (25P02), so every later statement failed for an unrelated reason.
  Each statement is now savepoint-protected; failures are still recorded, nothing is swallowed.
- **`skipped` was never enforced.** A restore that lost constraints could commit and report
  success. `SKIPPED` is now fatal as `STRUCTURE_RESTORE_INCOMPLETE`; unknown sequence state is
  fatal as `SEQUENCE_RESTORE_INCOMPLETE`.

Fault injection at every requested point — verified by asserting the target is either fully
restored or fully rolled back:

| Injected failure                     | Result                                                      |
| ------------------------------------ | ----------------------------------------------------------- |
| structure replay (bad constraint)    | `STRUCTURE_RESTORE_INCOMPLETE`, 0 tables survive            |
| first table insertion (duplicate PK) | rolled back, 0 rows, 0 tables                               |
| later dependent table (FK violation) | earlier table rolled back too                               |
| sequence restoration                 | rolled back with the data it belongs to                     |
| trigger re-enable                    | `TRIGGER_RESTORE_FAILED`, 0 rows survive                    |
| commit                               | reported as a failure, never as success                     |
| rollback                             | escalates to `ROLLBACK_FAILED`, target declared **UNKNOWN** |

All four `tgenabled` states are tested — O, D, R and A — including a single replay that touches
all four at once, and a test proving the audit trigger does not fire during replay but does fire
afterwards.

### 1.5 Privilege-reset errors were being discarded

Four pre-grant `REVOKE` calls had bare `catch {}` blocks justified by "the relation has nothing
to revoke". That covers one case (the object was never created). Any other failure — an absent
role, insufficient privilege, a per-kind syntax difference — leaves the default ACL in place,
and the restore then re-grants on top of it, producing privileges that are a **superset** of the
backup's, silently. They now report every failure except a genuinely absent role.

---

## 2. Remaining repository blockers

**None.** `test:fixture-parity` and `test:e2e` are both closed, and neither was closed by
weakening it.

### 2.1 `test:fixture-parity` — a genuine repository inconsistency, fixed

The check stripped `enquiry_metrics` from the **production** side while leaving it on the fixture
side. Both sides pin it to an empty `search_path`, so the only effect was to report it as
"fixture-only" and fail. `prodOnlyExpected` means _"production has it and the repository
migrations do not create it"_ — never _"do not compare it"_. Excluding it disabled verification
of the function's own declared gap.

Removing the exclusion fixes it: `"ok": true, "failures": []`.

Because fixing a red test is only legitimate if the test still fails when it should,
`npm run test:fixture-parity-mutation` breaks the fixture's reconstruction two ways and requires
the check to go red:

| Mutant                                      | Result                                      |
| ------------------------------------------- | ------------------------------------------- |
| fixture stops pinning `search_path`         | caught — `production-only: enquiry_metrics` |
| function reconstructed under the wrong name | caught — `fixture-only: enquiry_metrics_x`  |

### 2.2 `test:e2e` — a real run, not an exemption

The suite requires a compiled app. Rather than record "prerequisite missing" as a pass, the
build was run and the tests executed against it:

```
npm run build      → exit 0
npm run test:e2e   → 145 checks, 0 failure(s)
```

The suite still hard-fails with a named message when `.next` is absent, and
`test:e2e-isolation` asserts that message exists — so the missing-prerequisite path cannot
silently become a pass.

---

## 3. Unexecuted tests and environmental limitations

| Suite                                                      | Status                     | Reason                                                                                               |
| ---------------------------------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------- |
| `test:backup:pg`                                           | **NOT EXECUTED** (exit 42) | Needs `psql`, `pg_dump`, `pg_restore`. The archive format and the client scripts have no substitute. |
| `test:backup:full`                                         | **NOT EXECUTED** (exit 42) | Wraps the same script; same missing tools.                                                           |
| `test:integration`, `test:smoke`, `test:site`, `test:a11y` | Not executed               | Need a deployed environment, a running server, or a browser engine.                                  |

Real PostgreSQL **binaries** were obtainable (`embedded-postgres@17.4.0-beta.15`, server only),
so the restore logic itself was verified against a real server rather than PGlite — see §4. The
**client** tools could not be obtained: the Debian mirror is unreachable from this sandbox
(`apt-get update` cannot fetch `deb.debian.org`) and no npm package ships `pg_dump`/`psql`.

---

## 4. Production recovery limitations

### 4.1 What was verified on real PostgreSQL

`npm run test:restore-real-pg` — PostgreSQL **17.4**, started with `initdb` + `postgres` from the
binary tree, production-shaped source built from the repository's own applied-migration list,
restored into a second database on the same server:

```
postgres (PostgreSQL) 17.4 | 11/12 migrations applied | 9 checks, 0 failures
```

| Check                                                                     | Result                                                     |
| ------------------------------------------------------------------------- | ---------------------------------------------------------- |
| the whole restore completes                                               | committed                                                  |
| identity columns keep `attidentity`, NOT NULL and the same (null) default | 6 columns compared                                         |
| explicit insert into an ALWAYS identity column still rejected             | `growth_activity.id`                                       |
| every restored sequence hands out a value above the restored rows         | 6 sequences, all with headroom                             |
| every trigger in its original state                                       | 5 triggers                                                 |
| all four trigger states (O/D/R/A) survive a replay                        | `growth_evidence.growth_evidence_audit`                    |
| a real insert after the restore gets an id above every restored row       | `site_analytics_events`: id=3, max restored=0, rolled back |
| foreign keys survive                                                      | `growth_activity_actor_id_fkey`                            |
| a failed restore leaves the target empty                                  | error caught, 0 tables left                                |

The one migration that does not apply (`growthos_lifecycle`) fails because `public.enquiries`
does not exist in the chain; the repository supplies it from a loose SQL file, which is applied
instead. This is the architecture defect already documented in the reconciliation deliverables,
not a restore defect.

### 4.2 What is still NOT established

- **`pg_dump`/`pg_restore` were never exercised.** The B1–B4 fixes are in the logical replay
  path, which was verified; the archive path was not.
- **No restore against production was performed, and none should be inferred.**
- **Authentication is not recoverable by this restore.** `auth.users` is not in the dump, so a
  restore does not reproduce credentials and cannot. Nothing here should be read as recovering
  authentication, and no claim is made that it does.
- **The drill still reports against a production-shaped replica**, not production.

**Production recovery readiness is not claimed.**

---

## 5. C1 and its unresolved execution-context decisions

Untouched, still open, still needs an explicit decision.

| Context                                   | Can create a prospect? | Why                                |
| ----------------------------------------- | ---------------------- | ---------------------------------- |
| Authenticated owner UI (`requireOwner()`) | **Yes**                | `auth.uid()` resolves              |
| `postgres`, no JWT                        | No                     | `actor_id` / `created_by` NOT NULL |
| `service_role`                            | No                     | **no table grants** — fails on ACL |
| `authenticated`, no JWT                   | No                     | RLS + `created_by` default         |
| Restore / `db push`                       | No                     | same as no-JWT                     |

No `service_role` table grants were added and no audit constraint was weakened. Both would need a
separate security justification and explicit authorization.

---

## 6. Merge approval requirements

1. A green board. **Met**: 45/45 measured suites, 0 failures, from a clean tree.
2. Every fix load bearing. **Met**: 9/9 mutants killed for B1–B4; 2/2 for fixture parity.
3. The two previously-red suites closed without weakening them. **Met** (§2).
4. Real PostgreSQL verification of the restore logic. **Met** (§4.1).
5. `pg_dump`/`pg_restore` path exercised. **NOT met** — requires a CI job with client binaries.
6. C1 decided. **NOT met.**

---

## 7. Production authorization requirements

Not requested, not sought, and outside this phase:

- No production DDL, DML, grants or migration runs.
- No production backup creation.
- No deployment.
- No merge of PR #37, which remains **OPEN and DRAFT**.

Any production restore would additionally need, at minimum, the `pg_dump`/`pg_restore` path
exercised against a real cluster first, a decision on C1, and explicit authorization.

---

## Recommendation

**Do not merge yet (merge gate M-1 holds — previously cited as "D9", see
`25-canonical-authorization-register.md` §4).**

The four blockers are fixed and each is proven load bearing; the board is green; the restore is
verified usable on real PostgreSQL 17.4. Two things are still outstanding and neither is a
formality:

- the `pg_dump`/`pg_restore` path has never been run against a real cluster, which needs a CI job
  with client binaries;
- C1 is undecided.

Neither blocks the _code_; both block calling this ready.
