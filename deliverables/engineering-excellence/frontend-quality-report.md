# Frontend quality report

## Verified facts

| Fact                            | Value                                         | Source                               |
| ------------------------------- | --------------------------------------------- | ------------------------------------ |
| Routed pages                    | 39                                            | `find app -name page.tsx`            |
| Client components               | 18 files marked `'use client'`                | `grep`                               |
| Total components                | 15 shared + page-local                        | `components/*.tsx`                   |
| Pages crawled by the site audit | 32                                            | `docs/qa-2026-12-06/site-audit.json` |
| Images checked                  | 94                                            | same                                 |
| Broken images                   | 0                                             | same                                 |
| Internal links                  | 25, all resolving                             | same                                 |
| External links                  | 15, all resolving                             | same                                 |
| Problems found                  | **0**                                         | same                                 |
| axe-core WCAG 2.2 AA violations | **0**                                         | CI run `48663091831`                 |
| CLS                             | **0** on all 6 measured route/profile pairs   | `perf-results.json`                  |
| JS payload                      | **1 KB** per route                            | same                                 |
| Type check                      | clean, strict                                 | `npm run typecheck`                  |
| Lint                            | clean                                         | `npm run lint`                       |
| Server/client boundary          | `server-only` on 7 modules, enforced at build | CI                                   |

## Rendering model

Server components by default, with 18 client components where interaction requires it. The
consequence is measurable rather than stylistic: **1 KB of JavaScript per route**. The
site ships HTML and hydrates almost nothing.

This is the reason the performance numbers hold up without a bundler budget file: the
approach avoids the bundle, so there is nothing to budget.

## Design and content integrity

The site audit crawls every page and checks every image and link. Current state:

```
32 pages, 94 images, 25 internal links, 15 external links, 0 problems
```

### The defect this caught

Two portfolio entries linked to GitHub repositories that are **private**, so their "View
source" links returned **HTTP 404**. The build, the type check and every unit suite were
green; only a crawl of the live site found it.

Fixed in `691c114`:

- `repo` became optional in `lib/corporate.ts`;
- the two private projects carry an explicit `// Private repository: no public source link.`
  marker;
- `components/Corporate.tsx` renders the link only when `repo` is present;
- `scripts/site/portfolio-links.mjs` (`npm run test:portfolio-links`) is a network-free
  guard, mutation-tested in both directions — removing a marker produces 2 problems,
  un-guarding the renderer produces 1.

**Before:** 2 of 9 portfolio links dead. **After:** 7 of 7 live links return 200, and 2
private projects correctly show no link.

That the guard is network-free matters: it runs on every pull request in under 200 ms,
rather than only when someone runs a full crawl against a deployed site.

## Findings

### F-01 — Two dead outbound links. **P1, FIXED.**

Above. The general lesson: a link's validity is not a property of the source, so no static
check could have caught it — which is why the durable fix is a data invariant plus a guard,
not a one-time correction.

### F-02 — `components/ContactForm.tsx` is 590 LOC. **P3, open.**

Form state, validation, submission and presentation in one component. Testable through the
Zod resolver suite, which is clean. Splitting is a P3 refactor.

### F-03 — `app/admin/growth-os/prospects/[id]/page.tsx` is 923 LOC. **P3, open.**

The largest file in the repository. Detailed in `architecture-inventory.md` (A-01).

### F-04 — No component-level rendering tests. **P3, open.**

Component behaviour is covered indirectly by the e2e suite (145 checks) and the resolver
suite. There are no isolated component tests, and the mandate's prohibition on replacing
real behaviour with mocks makes trivial snapshot tests unattractive. Recorded honestly as a
gap rather than papered over with snapshots that assert nothing.

### F-05 — Only 3 routes have performance measurements. **P4, open.**

32 pages crawled for correctness, 3 timed.

## What the frontend does well, with evidence

| Claim                          | Evidence                              |
| ------------------------------ | ------------------------------------- |
| No layout shift                | CLS 0 across six measurements         |
| Fast interaction               | 1 KB JS per route                     |
| Accessible to automated checks | 0 axe violations on WCAG 2.2 AA rules |
| No broken imagery              | 94 images checked                     |
| Server/client boundary holds   | `server-only` enforcement in CI       |
| Typed throughout               | strict `typecheck` clean              |
| Consistent formatting          | `format:check` clean                  |

## What is not claimed

- Not "accessible". Automated scans cover a fraction of WCAG 2.2 AA; no assistive-technology
  testing was performed.
- Not "fast everywhere". Six measurements are six measurements.
- No visual regression testing. No cross-browser layout comparison beyond the CI browser
  runs.
