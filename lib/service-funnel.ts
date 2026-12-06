/**
 * Per-service conversion funnel content.
 *
 * Every claim here must stay honest: portfolio evidence is cited only where it
 * genuinely exists, budget figures are indicative scoping aids (not quotes and not
 * fixed packages), and no outcome is guaranteed. Each page is a landing page that
 * campaign links can point at directly (/services/<slug>?utm_...).
 */
export type ServiceFunnel = {
  problems: string[];
  deliverables: string[];
  benefits: string[];
  evidence: Array<{ id: string; title: string; note: string }>;
  faqs: Array<{ q: string; a: string }>;
  budgetBand: string;
  budgetNote: string;
};

export const serviceFunnel: Record<string, ServiceFunnel> = {
  software: {
    problems: [
      'Critical records live in spreadsheets that only one person fully understands.',
      'Manual data entry and copy-paste workarounds consume staff time every week.',
      'You need one system to manage work, but off-the-shelf tools demand process compromises.',
      'Past builds were abandoned because nobody agreed where the data lived or who owned it.',
    ],
    deliverables: [
      'Agreed workflow and data map before any architecture is chosen',
      'Role-based application (web or desktop) built to the agreed first release',
      'Acceptance checklist tied to the records and reports you actually use',
      'Documentation and operating notes for handover to your team',
      'Maintenance and extension path scoped as an explicit option, not assumed',
    ],
    benefits: [
      'One agreed place for work, records and reporting',
      'Fewer transcription errors and duplicated records',
      'A system your team was taught to use, not just handed',
      'Clear ownership of data and permissions from day one',
    ],
    evidence: [
      {
        id: 'knowledge-land-cbt',
        title: 'Knowledge Land CBT',
        note: 'Education software built for repeatable examinations — question administration, timed student interface.',
      },
      {
        id: 'femzyk-fleet',
        title: 'FEMZYK Fleet',
        note: 'Fleet records, trips, assignments, fuel and reporting; local-database desktop edition with a separate web edition.',
      },
      {
        id: 'contact-book-pro',
        title: 'Contact Book Pro',
        note: 'Searchable contacts with validation, recycle bin and restore.',
      },
    ],
    faqs: [
      {
        q: 'Do I need a finished specification before talking to you?',
        a: 'No. Bring the problem and the records you rely on. We map the workflow together and agree a first release before building.',
      },
      {
        q: 'Who owns the code and data?',
        a: 'You do. Ownership, hosting and any third-party licences are stated explicitly in the quote so there is no ambiguity at handover.',
      },
      {
        q: 'Can you work with our existing data?',
        a: 'Usually, yes — migration feasibility depends on data quality and format. We assess samples during scoping and flag risks before committing.',
      },
      {
        q: 'What happens after launch?',
        a: 'Handover includes documentation and an acceptance checklist. Ongoing maintenance, training or extensions can be scoped separately — nothing is silently bundled.',
      },
    ],
    budgetBand: '$1,000–$9,999+ USD',
    budgetNote:
      'Most focused first releases land in the Advanced band; smaller bounded tools can start lower. Scope, not wishful thinking, sets the number.',
  },
  web: {
    problems: [
      'Your site looks dated, loads slowly, or is hard to update without breaking it.',
      'Visitors arrive but cannot tell what to do next, so enquiries stall.',
      'You depend on a builder you do not control, with awkward or missing export paths.',
      'Search engines struggle to understand thin or duplicated pages.',
    ],
    deliverables: [
      'Page inventory and per-page goal: inform, build trust, or convert',
      'Responsive design across phone, tablet and desktop',
      'Content structure, headings and metadata for discoverability',
      'Contact journey wired to your real inbox, WhatsApp or CRM',
      'Publishing guide so your team can edit safely',
    ],
    benefits: [
      'A site that explains the offer and routes visitors to action',
      'Editing guidance your team can actually follow',
      'Accessible, maintainable implementation instead of fragile templates',
      'Technical SEO foundations — without ever promising rankings',
    ],
    evidence: [
      {
        id: 'femzyk-fleet',
        title: 'FEMZYK Fleet (web edition)',
        note: 'A Next.js edition of the fleet system published at its listed URL — a real production web build.',
      },
    ],
    faqs: [
      {
        q: 'WordPress or custom?',
        a: 'Whichever fits your editing needs and integrations. We decide after the inventory — not before it.',
      },
      {
        q: 'Will you guarantee first-page rankings?',
        a: 'No. We build technical SEO foundations (structure, speed, metadata). Rankings depend on competition and cannot be guaranteed honestly.',
      },
      {
        q: 'Can you take over a site someone else built?',
        a: 'Often yes. We assess the stack, content and access first, and quote remediation separately from any rebuild.',
      },
      {
        q: 'What about hosting and a domain?',
        a: 'We can configure both, but ownership stays with you. Hosting and subscription costs are confirmed in the quote, not buried in it.',
      },
    ],
    budgetBand: '$250–$4,999+ USD',
    budgetNote:
      'Single focused pages start in the Growth band; multi-page builds and storefronts usually land in Professional or Advanced.',
  },
  ai: {
    problems: [
      'Document-heavy work (reports, extraction, review) eats hours nobody enjoys.',
      'Pilot demos you saw elsewhere were never scoped, evaluated or made safe.',
      'Staff use generic chat tools with no control over accuracy or privacy.',
      'You cannot tell whether an AI integration is worth its running cost.',
    ],
    deliverables: [
      'Task triage: what automates, what stays human, what must be measured',
      'Prototype against representative, non-sensitive sample data',
      'Evaluation notes: error rates, failure modes, human review points',
      'Integration into your application or workflow with a fallback path',
      'Practical recommendation — including honestly saying “don’t do this yet”',
    ],
    benefits: [
      'Hours returned on repetitive reading and drafting tasks',
      'Reviewable outputs with a person in control of decisions',
      'Clear operating-cost visibility before you scale usage',
      'No mystery: you know what the model can and cannot do here',
    ],
    evidence: [
      {
        id: 'resumerank',
        title: 'ResumeRank (demonstration)',
        note: 'Post-3MTT document pipeline extracting and comparing candidates for human review — not an automated hiring decision.',
      },
    ],
    faqs: [
      {
        q: 'Can AI screen my candidates or customers for me?',
        a: 'It can assist with comparison and extraction. Decisions with consequences stay with you; we design review points, not rubber stamps.',
      },
      {
        q: 'Which model will you use?',
        a: 'The one that fits the task and your budget. We evaluate on your samples and report accuracy and cost trade-offs before integrating.',
      },
      {
        q: 'What does it cost to run?',
        a: 'We measure it during evaluation and include an estimate in the proposal. Token costs are never silently bundled.',
      },
      {
        q: 'Is our data safe?',
        a: 'We scope data handling explicitly — what is sent where, retention, and redaction where required. Sensitive data never enters a demo.',
      },
    ],
    budgetBand: '$500–$10,000+',
    budgetNote:
      'Engagements span $500–$10,000+: scoped prototypes start at the lower end; production integrations with evaluation and human-review workflows land higher. Scope, not wishful thinking, sets the number.',
  },
  automation: {
    problems: [
      'The same numbers are typed into two or three systems every day.',
      'Enquiries bounce between inbox, spreadsheet and CRM until someone drops one.',
      'Nightly or hourly jobs failed silently last month and went unnoticed for days.',
      'Reporting is a manual ritual of exports, joins and copy-paste.',
    ],
    deliverables: [
      'Mapped source-of-truth records and the manual steps between them',
      'Documented field mappings, validation and error handling',
      'Integrations built against real API contracts with retries and idempotency',
      'Test cases for duplicate events, partial failures and provider outages',
      'Operational guidance: what to check, what alerts mean, who owns what',
    ],
    benefits: [
      'No more double entry between the tools you already pay for',
      'Failures you can see and explain instead of silent drift',
      'Reports that arrive without manual assembly',
      'A paper trail of exactly what happened and when',
    ],
    evidence: [],
    faqs: [
      {
        q: 'Which systems can you connect?',
        a: 'Anything with a usable API or webhook contract — plus scheduled jobs and database-level integration where appropriate. No API, no honest promise.',
      },
      {
        q: 'What if a provider rate-limits us?',
        a: 'Designed for: we set expectations on frequency, add backoff and alerting, and document what to do when limits are hit.',
      },
      {
        q: 'Who owns the integration afterwards?',
        a: 'You do — with documentation, credentials you hold, and optional maintenance support. Nothing is locked to us.',
      },
      {
        q: 'How do we know it still works next quarter?',
        a: 'We include monitoring notes and, if you want it, a lightweight heartbeat report. Silent breakage is a design failure, not a fact of life.',
      },
    ],
    budgetBand: '$500–$10,000+',
    budgetNote:
      'Engagements span $500–$10,000+: single-direction syncs start at the lower end; bidirectional, monitored multi-system pipelines usually land in the Enterprise range or beyond.',
  },
  design: {
    problems: [
      'Every asset looks like it came from a different company.',
      'Campaign graphics are produced reactively, under deadline, without direction.',
      'Slide decks and one-pagers undersell work that is actually strong.',
      'Templates exist but nobody uses them consistently.',
    ],
    deliverables: [
      'Audience, reference and channel brief agreed before any pixel is placed',
      'Visual direction: palette, type pairing and layout grid',
      'Channel-specific exports (social, banners, slides, print where needed)',
      'Editable files where agreed, so your team can adapt confidently',
      'Usage notes: what must not change and why',
    ],
    benefits: [
      'Recognition: materials that look like one company, everywhere',
      'Faster future production with reusable direction',
      'Clearer message hierarchy on the page that converts',
      'Fewer “can you just make it pop” revision cycles',
    ],
    evidence: [],
    faqs: [
      {
        q: 'Can you work from our brand or do we need one first?',
        a: 'Either. If you have one we extend it; if not we define a direction for the campaign rather than a full rebrand unless you want one.',
      },
      {
        q: 'Do you do logos?',
        a: 'We can, as part of a defined engagement. We do not sell logo-only packages — identity works when it serves everything else.',
      },
      {
        q: 'How many revision rounds are included?',
        a: 'Agreed up front (typically two for direction + one for execution). Extra rounds are quoted, never sprung on you.',
      },
      {
        q: 'What formats do we get?',
        a: 'Ready-to-publish exports for the agreed channels plus editable masters within agreed tools (e.g. Canva) where practical.',
      },
    ],
    budgetBand: '$250–$499+ USD',
    budgetNote:
      'A focused campaign kit starts in Growth; multi-asset systems span Professional and above.',
  },
  writing: {
    problems: [
      'Your technology is strong but the words undersell it.',
      'Website pages say what you do, not why it matters to the reader.',
      'Documentation exists but nobody outside the author can follow it.',
      'Articles get written, abandoned in drafts, and never published.',
    ],
    deliverables: [
      'Reader, action and tone defined before drafting',
      'Structure: headline logic, scannable sections, one job per page',
      'Copy or documentation in the agreed format (site, deck, PDF, Markdown)',
      'Two revision passes with your factual corrections folded in',
      'Voice and terminology notes for whoever edits next',
    ],
    benefits: [
      'Pages that route readers to the next action',
      'Technical accuracy checked against your material, not invented',
      'Documentation new joiners can actually use',
      'A publishable cadence instead of an infinite draft folder',
    ],
    evidence: [],
    faqs: [
      {
        q: 'Can you write about technical topics?',
        a: 'Yes — with your source material, repos or interviews. We never fabricate specifications or performance claims.',
      },
      {
        q: 'Will you interview us?',
        a: 'If we agree it is the reliable route — a short recorded call is usually enough. Silence produces generic copy; specifics produce trust.',
      },
      {
        q: 'Do you handle SEO?',
        a: 'We write with structure and search intent in mind. We do not promise rankings — nobody can honestly.',
      },
      {
        q: 'Can you take over our newsletter/blog?',
        a: 'Yes, on a scoped cadence with a review step before anything publishes. No ghost work without your sign-off.',
      },
    ],
    budgetBand: '$250–$499+ USD',
    budgetNote:
      'Single pages start in Growth; site-wide rewrites and documentation systems span Professional and Advanced.',
  },
  training: {
    problems: [
      'Your team bought tools and only scratches the surface.',
      'One person knows the system; when they leave, nobody can operate it.',
      'Generic courses do not map to your stack or your records.',
      'You want practical capability, not certificates to hang up.',
    ],
    deliverables: [
      'Skills baseline: what you can do now vs what you want to do',
      'Learning plan tied to real tasks from your own work',
      'Short demonstrations, guided practice and review of your output',
      'Exercises and reference notes kept after the sessions end',
      'A final review against the agreed outcome, not a vague vibe',
    ],
    benefits: [
      'Capability your team retains because they built it on real work',
      'Less dependence on one person holding all the knowledge',
      'Confidence to extend the tool instead of fearing it',
      'A written trail of what was covered and agreed',
    ],
    evidence: [],
    faqs: [
      {
        q: 'Who can attend?',
        a: 'Your team, mixed levels included — we pace to the room and split exercises when the gap is large.',
      },
      {
        q: 'Online or in person?',
        a: 'Remote-first over video is the default; in person within Lagos can be discussed. Either way it is live and interactive.',
      },
      {
        q: 'Do you provide certificates?',
        a: 'We can issue a certificate of completion for the sessions agreed. It is evidence of effort, not an accredited qualification.',
      },
      {
        q: 'Can you train on our own codebase or tools?',
        a: 'Yes — that is where training pays back fastest. Share access constraints up front and we adapt.',
      },
    ],
    budgetBand: '$100–$299+ USD',
    budgetNote:
      'Single-session focused topics start in Entry; multi-session team programmes span Growth and Professional.',
  },
};
