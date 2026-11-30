# Incident record — production rendering regression (2026-11-30)

## What happened

Owner reported after the PR #33 merge auto-promoted to production that most pages
no longer rendered correctly and the homepage hero heading broke mid-phrase with
what looked like literal entities.

## Deployment identified

- URL: https://kerifem-digital-ventures-7evc7sey3-kerifem.vercel.app/
- Vercel deployment: dpl_4T9ET1JhZWoByesr6kv4ZbMYByD1 · project kerifem-digital-ventures
- Target: **production**, status READY, alias assigned 2026-11-30T~ (created 1796045999306)
- Commit: `ccd968b` — "Merge pull request #33 …" — created by the owner's merge on GitHub
- Tree: identical to branch tip `92b138e` (verified `git diff ccd968b HEAD` — empty)
- Build: PASS (Vercel + local `next build`, 40/40). **Build health ≠ visual health.**

## Root causes

1. **Hero heading wrapped mid-phrase**: `.studio-hero-title` (introduced in PR #32,
   `c74babf`) capped the heading at `max-width: 15ch`. Each intended line is
   wider than 15ch at every clamp size ("Digital solutions." = 18 chars,
   "Intelligent systems." = 20 chars, "Real-world impact." = 18 chars), so each
   phrase wrapped after its first word — reported as "Digital / solutions." etc.
   No HTML entities existed anywhere in source or SSR markup (searched for
   `&#x20;`, `&amp;#x20;`, `&#32;`, `&nbsp;`, `&#160;` — zero hits); the trailing
   spaces at wrap points read as literal entity breaks on screen.
2. **Client-side navigations left reveal targets permanently hidden**:
   `components/Reveal.tsx` scanned `[data-reveal]` **once at layout mount**.
   The App Router does not remount the root layout on client-side navigation,
   so pages opened by in-app navigation had their sections observed by nobody
   while `html.reveal-ready` remained set — every below-fold section stayed at
   `opacity: 0` (with blur) forever. Direct loads and above-fold content were
   unaffected; client-navigated pages appeared missing/broken, matching the
   report. The 2s fail-safe did not re-arm for late-inserted elements.

## Fix (on `arena/5c8774ef-kerifem-digital-ventures`)

- `app/page.tsx`: hero h1 now renders each phrase in its own
  `.studio-hero-line` block (no `<br>`, no entities).
- `app/globals.css`: removed `max-width: 15ch`; per-line `white-space: nowrap`
  with font sizes fitted per breakpoint (desktop ≤55px, ≤980px fluid, ≤640px
  clamps to ~26px at 375px); added a pure-CSS reveal backstop keyframe so even a
  total JS/observer failure shows content within ~2.1s.
- `components/Reveal.tsx`: route-aware (`usePathname()` re-scan), reveals
  in-view elements immediately, 2s fail-safe per navigation, never removes
  `reveal-ready`, reduced-motion unchanged.

## What was NOT done / not verified

- No browser was available in this environment: Playwright's CDN is unreachable
  and the system lacks the shared libraries Chromium requires; `fetch_page`
  returns markdown (no pixels) and strips `<header>` elements. Visual sign-off
  remains with the owner — but the two reported defects are deterministic
  code-level faults with unambiguous fixes, verified at markup/CSS-build level
  and via HTTP 200 on all public routes on the fixed build.
- No merge/promotion, no production DB changes, no env changes, no feature work.

## Rollback path (owner action)

Previous production (known-good): deployment `dpl_GzbGANid2nnArsKuiBUd9St3crKy`
(main `efcc935`, PR #32 merge) remains READY and is preserved; the owner can
redeploy/promote it in the Vercel UI if instant rollback is preferred over
merging the fix PR.
