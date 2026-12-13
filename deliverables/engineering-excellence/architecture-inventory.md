# Architecture inventory

## Verified facts — shape of the repository

| Element                          | Count                | Measured by                      |
| -------------------------------- | -------------------- | -------------------------------- |
| Routed pages (`app/**/page.tsx`) | 39                   | `find app -name page.tsx`        |
| API route handlers               | 2                    | `find app/api -name route.ts`    |
| Components                       | 15 (plus page-local) | `components/*.tsx`               |
| `lib/` modules                   | 60                   | `find lib -name '*.ts'`          |
| Migrations                       | 21                   | `supabase/migrations/*.sql`      |
| Public tables                    | 35                   | replay from zero                 |
| Indexes                          | 79                   | replay from zero                 |
| Files over 500 LOC               | 9                    | `wc -l` over all `.ts/.tsx/.mjs` |
| Source LOC                       | 28,545               | `app/`, `lib/`, `components/`    |
| Test/script LOC                  | 13,985               | `scripts/`                       |

Stack: Next.js 15 App Router, React 19, TypeScript, Tailwind, Supabase (Postgres). One
package, one lockfile. No monorepo, no workspace packages.

## Layering, and whether it holds

```
app/            routing, server components, server actions
  api/          2 route handlers (enquiry, analytics collect)
components/     presentation; 18 of them are 'use client'
lib/            domain logic; 60 modules, framework-free where it matters
supabase/
  migrations/   21 forward-only SQL migrations
scripts/        verification suites, backup pipeline, operational tooling
```

Three structural claims were checked rather than assumed:

| Claim                                                     | Verification                                                                                                        | Result                                                                            |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `lib/` does not import React                              | `grep` for `react` imports in `lib/`                                                                                | holds — domain logic is testable without a renderer                               |
| Server-only modules cannot be pulled into a client bundle | `server-only` imported in 7 modules, enforced by `--conditions=react-server` in CI                                  | holds — this was _broken_ until `server-only` was declared as a dependency (G-12) |
| Admin pages are gated server-side, not by hiding UI       | every `/admin/*` route requested and observed 307 → sign-in; `requireOwner()` in the layout and in each data loader | holds                                                                             |

The second row is worth dwelling on: the pattern was present in source but the package
was never declared, so the guarantee was not actually enforced. It was found and fixed in
this workstream. That is the difference between "the code looks right" and "the
constraint is load-bearing".

## God files (G-15)

| File                                          | LOC | Nature                                                         | Assessment                                                                                                                                                         |
| --------------------------------------------- | --- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `app/admin/growth-os/prospects/[id]/page.tsx` | 923 | Server component: form handling, multiple panels, data loading | **Genuine smell.** No SQL in the file (the six `select` matches are HTML `<select>` elements), so it is not a layers violation — it is one screen doing five jobs. |
| `scripts/e2e/full-workflow-check.mjs`         | 884 | End-to-end scenario script                                     | Acceptable: a linear scenario reads better in one file than split across five by phase.                                                                            |
| `lib/guide-intent.ts`                         | 772 | Intent classification rules                                    | Borderline. Data-heavy rule tables; split by intent family would help.                                                                                             |
| `scripts/e2e/mock-supabase.mjs`               | 704 | Test double                                                    | Acceptable: it mirrors a schema, and fragmenting it would hurt.                                                                                                    |
| `scripts/backup/backup.mjs`                   | 631 | Backup orchestration                                           | Borderline; the phases are separable.                                                                                                                              |
| `components/ContactForm.tsx`                  | 590 | Form with validation and states                                | Borderline.                                                                                                                                                        |
| `scripts/db/permission-matrix.mjs`            | 543 | Security assertion matrix                                      | Acceptable: a matrix belongs in one place so it can be read as a whole.                                                                                            |
| `lib/graphics-gallery.ts`                     | 529 | Gallery data                                                   | Acceptable: data, not logic.                                                                                                                                       |
| `components/GraphicsGallery.tsx`              | 515 | Gallery UI                                                     | Borderline.                                                                                                                                                        |

**No LOC ceiling was imposed.** A score-driven split of a 923-line page into four files
moves the same code and reduces nothing. The extraction plan for the top three is a
recommendation below.

Aribase reported `god_files_over_500_loc=5` and a 26,382 LOC total. Both undercount the
current tree (9 and 28,545) because its copy was stale. The _finding_ was directionally
right even where the number was not.

## Findings

### A-01 — The prospects page is one screen with five responsibilities. **P3, open.**

923 LOC: list rendering, detail editing, several recommendation panels, form state, and
data loading. It is the only file in the repository where a reviewer genuinely cannot hold
the whole unit in their head.

**Recommendation (not performed):** extract the recommendation panels into sibling
components taking explicit props, then move the data loading into a `load.ts` beside the
page — the pattern the proposals route (`[id]/load.ts`) already uses. That is a
behaviour-preserving refactor with an existing test (`test:e2e`, 145 checks) to catch
regressions. Not done in this pass because it is a large mechanical diff whose risk
exceeds its benefit inside a mandate that also had to fix real security and CI defects.

### A-02 — `lib/guide-intent.ts` mixes rule data with resolution logic. **P4, open.**

772 LOC, 99.61% covered. Splitting would improve navigability. Low value, low risk.

### A-03 — No architectural boundary is enforced by tooling. **P3, open.**

Nothing stops a future change from importing a server-only module into a client component
except the `server-only` marker, which is a runtime guard rather than a lint rule. An
ESLint `no-restricted-imports` boundary would catch it earlier.

## What was deliberately left alone

- **No framework or architecture rewrite.** The App Router structure is idiomatic and the
  layer boundaries hold.
- **No monorepo conversion.** One deployable, one package. Splitting it would add build
  tooling for no benefit — and Aribase's "+2 bonus" for a monorepo is a scoring artefact,
  not an engineering goal.
- **No state-management library.** Server components plus local state cover the needs.
