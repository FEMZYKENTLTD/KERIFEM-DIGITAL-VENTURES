/**
 * Per-service landing-page content.
 *
 * Prices are the existing advertised planning bands, not fixed packages or
 * quotations. Timelines are explicitly labelled planning estimates and must be
 * confirmed in a written proposal. Evidence is limited to portfolio captures;
 * no customer outcomes or deployment status are inferred from screenshots.
 */
export type ServiceFunnel = {
  headline: string;
  audience: string;
  offer: string;
  heroCta: string;
  finalCtaHeading: string;
  finalCtaCopy: string;
  problems: string[];
  deliverables: string[];
  benefits: string[];
  process: Array<{ title: string; description: string }>;
  timeline: { range: string; context: string };
  evidence: Array<{
    title: string;
    note: string;
    href: string;
    image?: string;
    imageAlt?: string;
    imageWidth?: number;
    imageHeight?: number;
    caption?: string;
  }>;
  faqs: Array<{ q: string; a: string }>;
  budgetBand: string;
  budgetNote: string;
};

const pricingAnswer =
  'The range shown on this page is an indicative USD planning band, not a fixed package or a quote. We confirm the deliverables, assumptions, exclusions, schedule and fee in writing after reviewing the brief; changes to agreed scope are discussed and priced before work is added.';
const revisionAnswer =
  'The written proposal states the review points and revision rounds included for the agreed deliverables. Feedback is gathered against that scope; new requirements or additional rounds are discussed and quoted before they are started.';
const supportAnswer =
  'The handover and any included support period are stated in the written proposal. Ongoing maintenance, updates or additional sessions are separate unless they are expressly included.';
const ownershipAnswer =
  'Ownership of bespoke deliverables transfers after full payment under the engagement terms. Third-party software, fonts, stock assets, platforms and other licensed materials remain subject to their own licences; any editable/source files and access handover are listed in the agreed scope.';

export const serviceFunnel: Record<string, ServiceFunnel> = {
  software: {
    headline: 'Bring scattered records into a workflow your team can follow.',
    audience:
      'Operations and education teams outgrowing spreadsheets, paper logs or disconnected tools.',
    offer:
      'Scope a first-release desktop or web application around the people, records, reports and exceptions that matter to your work.',
    heroCta: 'Scope my software project',
    finalCtaHeading: 'Start with one workflow to improve',
    finalCtaCopy:
      'Tell us who uses the process, what records it depends on and where the current approach breaks down. We will assess fit and send a written scope, schedule and quote for approval before paid build work begins; any chargeable discovery is agreed separately.',
    problems: [
      'Critical records live in spreadsheets that only one person fully understands.',
      'Manual data entry and copy-paste workarounds consume staff time every week.',
      'You need one system to manage work, but off-the-shelf tools demand process compromises.',
      'Past builds were abandoned because nobody agreed where the data lived or who owned it.',
    ],
    deliverables: [
      'Agreed workflow, user-role and data map before an architecture is chosen',
      'A desktop or web application built to the approved first-release scope',
      'Acceptance checklist tied to the records and reports you actually use',
      'Documentation and operating notes for your team',
      'A separately scoped path for maintenance or later extensions, if needed',
    ],
    benefits: [
      'A clearer place for agreed work, records and reporting',
      'Fewer opportunities for transcription errors and duplicate records',
      'A system your team is shown how to use, not simply handed over',
      'Data, access and ownership decisions made explicit before build work',
    ],
    process: [
      {
        title: 'Map the workflow',
        description:
          'We discuss users, records, reports, exceptions, current tools and constraints. Representative sample data helps us check migration and reporting assumptions.',
      },
      {
        title: 'Agree the first release',
        description:
          'We document the proposed features, roles, exclusions, acceptance checks, dependencies, planning dates and fee. Work starts only after you approve the written terms.',
      },
      {
        title: 'Build in reviewable steps',
        description:
          'The core workflow is developed against the agreed scope, with review points so you can check the shape of the system before later work is locked in.',
      },
      {
        title: 'Test and accept',
        description:
          'We check representative records, permissions, reports and agreed edge cases, then review the acceptance checklist and any remaining issues together.',
      },
      {
        title: 'Hand over and support',
        description:
          'You receive the agreed code, operating notes and access handover. Any included support period is written into the proposal; ongoing maintenance is separate unless included.',
      },
    ],
    timeline: {
      range: 'Planning guide: about 4–10 weeks for a bounded first release.',
      context:
        'The estimate begins only after scope, representative data, access and approvals are ready. Data migration, complex integrations or additional roles can extend it. The written proposal confirms dates; review and third-party delays can shift them.',
    },
    evidence: [
      {
        title: 'Knowledge Land CBT Suite',
        note: 'A computer-based examination suite with student exam screens, scoring and exam administration.',
        href: '/portfolio/knowledge-land-cbt',
        image: '/projects/klc-5.webp',
        imageAlt:
          'Knowledge Land CBT student exam screen with a sample question and navigation controls',
        imageWidth: 720,
        imageHeight: 420,
        caption: 'Portfolio screenshot · education software',
      },
      {
        title: 'Contact Book Pro',
        note: 'A desktop address book with search, input validation and a recycle bin for restoring contacts.',
        href: '/portfolio/contact-book-pro',
        image: '/projects/contacts-1.webp',
        imageAlt: 'Contact Book Pro desktop application form for adding a contact',
        imageWidth: 1200,
        imageHeight: 675,
        caption: 'Portfolio screenshot · desktop application',
      },
    ],
    faqs: [
      { q: 'How is a software project priced?', a: pricingAnswer },
      {
        q: 'What is included in the first release?',
        a: 'We agree the user roles, workflows, data, reports, integrations and acceptance checks before development. A first release is deliberately limited to the agreed needs; later features are scoped separately.',
      },
      {
        q: 'What should I prepare before scoping?',
        a: 'Bring a process walkthrough, the people who use it, sample or anonymised records, reports you rely on and any device, connectivity or access constraints. Do not send passwords or sensitive live data in an initial enquiry.',
      },
      {
        q: 'How long does a bounded first release take?',
        a: 'The current planning guide is about 4–10 weeks after scope, access, representative data and approvals are ready. Migration, integrations and review delays may extend it; the proposal sets the project schedule.',
      },
      { q: 'How are reviews and revisions handled?', a: revisionAnswer },
      { q: 'What support is included after handover?', a: supportAnswer },
      { q: 'Who owns the code and data?', a: ownershipAnswer },
      {
        q: 'Can this be a desktop app or a browser-based system?',
        a: 'Either may fit. The choice depends on who needs access, devices, connectivity, data location, deployment and maintenance needs. We assess those constraints before recommending a stack; hosting or third-party costs are listed separately.',
      },
    ],
    budgetBand: '$1,000–$9,999+',
    budgetNote:
      'Workflow count, user roles, records, reporting, integrations and the agreed first release all shape the estimate.',
  },
  web: {
    headline: 'Help visitors understand your offer and choose a clear next step.',
    audience:
      'Small businesses, organizations and product teams whose current site is hard to navigate, update or trust.',
    offer:
      'Plan and build a responsive website or focused landing page with clear content hierarchy, an accessible contact journey and maintainable publishing guidance.',
    heroCta: 'Plan my website',
    finalCtaHeading: 'Give your website a clear job',
    finalCtaCopy:
      'Share the pages you need, the content and brand assets you already have, and where enquiries should go. We will clarify scope, responsibilities, launch checks and costs for your approval before implementation.',
    problems: [
      'Your site looks dated, loads slowly, or is hard to update without breaking it.',
      'Visitors arrive but cannot tell what to do next, so enquiries stall.',
      'You depend on a builder you do not control, with awkward or missing export paths.',
      'Search engines struggle to understand thin or duplicated pages.',
    ],
    deliverables: [
      'Page inventory and a clear purpose for each page',
      'Responsive layouts checked across phone, tablet and desktop widths',
      'Content structure, headings, metadata and canonical URLs where appropriate',
      'A contact journey connected to the agreed inbox, WhatsApp or CRM',
      'Publishing and launch guidance for your team',
    ],
    benefits: [
      'A clearer path from understanding the offer to taking action',
      'Editing guidance your team can follow',
      'An accessible, maintainable implementation instead of a fragile template',
      'Technical SEO foundations without a promise of rankings or traffic',
    ],
    process: [
      {
        title: 'Audit pages and goals',
        description:
          'We review the existing site, audience, key pages, content, brand materials and the action each page should support.',
      },
      {
        title: 'Plan and quote',
        description:
          'We propose the page set, platform, integrations, content responsibilities, acceptance checks, schedule and fee for your written approval.',
      },
      {
        title: 'Design and build',
        description:
          'We create the approved responsive experience and connect the contact journey and other agreed integrations using the access you provide.',
      },
      {
        title: 'Review and verify',
        description:
          'We check agreed routes, key devices, forms, page metadata, accessibility basics and content. Any launch dependencies are listed rather than assumed.',
      },
      {
        title: 'Publish and hand over',
        description:
          'After your approval, we follow the agreed publishing plan and transfer the documentation and access in scope. Hosting, domains and ongoing support are explicit proposal items.',
      },
    ],
    timeline: {
      range: 'Planning guide: about 2–5 weeks for a focused landing page or small business site.',
      context:
        'The estimate assumes the page list, content, brand assets and access are ready. Larger page sets, commerce, custom features, approvals or third-party dependencies can extend it. Dates are confirmed in writing and are not a launch guarantee.',
    },
    evidence: [
      {
        title: 'FEMZYK Fleet — Web Edition',
        note: 'A separate browser-based edition of the fleet system. This static repository capture demonstrates the interface only; the deployment has not been independently verified. Java Desktop Edition captures are separate.',
        href: '/portfolio/femzyk-fleet',
        image: '/projects/fleet-web-dashboard.webp',
        imageAlt:
          'Static repository capture of the FEMZYK Fleet browser-based Web Edition dashboard',
        imageWidth: 1200,
        imageHeight: 613,
        caption: 'Web Edition · static repository capture · deployment not verified',
      },
    ],
    faqs: [
      { q: 'How is website work priced?', a: pricingAnswer },
      {
        q: 'What is included in a website scope?',
        a: 'The proposal lists pages, content responsibilities, responsive layouts, forms, integrations, metadata and launch checks. E-commerce, memberships, custom accounts and other complex features are included only if separately specified.',
      },
      {
        q: 'What content and access should I provide?',
        a: 'Provide your approved logo and brand assets, page copy or source notes, images you have permission to use, contact destinations, domain/hosting access when needed and examples you like. We can quote copy development separately if required.',
      },
      {
        q: 'How long does a small site take?',
        a: 'The planning guide is about 2–5 weeks for a focused landing page or small business site once content, access and approvals are ready. Broader builds and waiting on reviews or providers extend the schedule; the proposal confirms dates.',
      },
      { q: 'How many design or content revisions are included?', a: revisionAnswer },
      {
        q: 'Which platform, hosting and technical SEO do you use?',
        a: 'WordPress or a custom stack is chosen after we review editing, integrations and maintenance needs. Hosting, domain ownership and recurring fees are agreed separately. We can implement technical SEO foundations, but cannot guarantee search rankings or traffic.',
      },
      { q: 'Who owns the site and its content?', a: ownershipAnswer },
      {
        q: 'Do you maintain the site after launch?',
        a: 'Only the support or warranty period stated in the proposal is included. Updates, monitoring, content changes and new features can be arranged separately; access and account ownership remain clear in the handover.',
      },
    ],
    budgetBand: '$250–$4,999+',
    budgetNote:
      'Page count, content readiness, editing needs, storefront flows and third-party integrations shape the estimate.',
  },
  ai: {
    headline: 'Test an AI workflow with human review before scaling.',
    audience:
      'Teams with a repeated document or text task and a person available to check important outputs.',
    offer:
      'Scope a small AI evaluation or integration, measure output quality and running-cost assumptions, and keep a human in control of consequential decisions.',
    heroCta: 'Scope an AI pilot',
    finalCtaHeading: 'Test one well-defined AI task',
    finalCtaCopy:
      'Describe the repeated task, the output you need and how a person would check it. We will assess sample-data, privacy, provider and cost constraints before proposing a prototype or integration.',
    problems: [
      'Document-heavy work (reports, extraction, review) eats hours nobody enjoys.',
      'Pilot demos you saw elsewhere were never scoped, evaluated or made safe.',
      'Staff use generic chat tools with no control over accuracy or privacy.',
      'You cannot tell whether an AI integration is worth its running cost.',
    ],
    deliverables: [
      'Task triage: what may be assisted, what stays human and what to measure',
      'A prototype using representative, non-sensitive sample data',
      'Evaluation notes covering errors, uncertainty and review points',
      'An integration plan with a fallback path where the scope calls for one',
      'A practical recommendation, including when not to proceed yet',
    ],
    benefits: [
      'A way to test repetitive reading or drafting before committing to scale',
      'Reviewable outputs with a person responsible for decisions',
      'Visibility into provider and operating-cost assumptions',
      'A documented view of what the model did and did not handle reliably',
    ],
    process: [
      {
        title: 'Choose the task',
        description:
          'We define the input, intended output, decision boundary, human review and what a useful result would mean for this specific workflow.',
      },
      {
        title: 'Agree the evaluation',
        description:
          'We document sample-data handling, provider options, measures, exclusions, costs to verify, schedule and fee before any paid work begins.',
      },
      {
        title: 'Prototype safely',
        description:
          'A bounded prototype is tested against representative examples you are entitled to use. Sensitive live data is not used in a demo unless a separate handling arrangement is agreed.',
      },
      {
        title: 'Review quality and limits',
        description:
          'We examine incorrect, incomplete and uncertain outputs, human-review requirements, provider failure paths and cost assumptions before recommending a next step.',
      },
      {
        title: 'Handover or stop',
        description:
          'If the evidence supports it, we hand over the agreed implementation and operating notes. If it does not, the scoped evaluation can end with a recommendation rather than an unjustified rollout.',
      },
    ],
    timeline: {
      range: 'Planning guide: about 2–6 weeks for an evaluated prototype or bounded integration.',
      context:
        'This depends on task clarity, safe sample data, provider access and review availability. Security review, larger datasets, production hardening or external provider approvals can extend it; the written proposal sets the schedule.',
    },
    evidence: [
      {
        title: 'ResumeRank (demonstration)',
        note: 'A document workflow that extracts and compares candidate information for human review. Scores do not make hiring decisions; this is a project demonstration capture, not a claim of live deployment or hiring outcomes.',
        href: '/portfolio/resumerank',
        image: '/projects/resumerank.webp',
        imageAlt:
          'ResumeRank demonstration interface for entering a job description and uploading resumes',
        imageWidth: 900,
        imageHeight: 464,
        caption: 'Demonstration capture · human review required',
      },
    ],
    faqs: [
      { q: 'How is AI integration priced?', a: pricingAnswer },
      {
        q: 'What kind of AI work is in scope?',
        a: 'We start with one bounded task such as document extraction, classification, assisted reporting or a feature inside an existing application. We do not promise a model can solve a problem until it is tested against suitable examples.',
      },
      {
        q: 'What materials should I prepare?',
        a: 'Bring sample inputs and the outputs a reviewer expects, with sensitive or identifying details removed. Also share who will check results, applicable data constraints and any existing provider or application requirements.',
      },
      {
        q: 'How long does an AI pilot take?',
        a: 'The planning guide is about 2–6 weeks for an evaluation or bounded integration after task, sample data and access are ready. Production hardening, external review or delayed approvals can extend it; the proposal confirms timing.',
      },
      {
        q: 'How are evaluation changes and revisions handled?',
        a: 'The proposal defines the evaluation set, measures and review rounds. New use cases or a substantially different data set change the scope and are agreed before additional work.',
      },
      { q: 'What support is available after the pilot?', a: supportAnswer },
      { q: 'Who owns the implementation and evaluation notes?', a: ownershipAnswer },
      {
        q: 'Which model or provider will be used, and what about privacy?',
        a: 'The choice depends on the task, permitted data handling, quality and cost. Provider terms, retention, access controls and usage charges are assessed before implementation. Outputs can be wrong; a human remains responsible for consequential decisions.',
      },
    ],
    budgetBand: '$500–$10,000+',
    budgetNote:
      'The task, evaluation examples, provider usage costs, human-review steps and integration scope shape the estimate.',
  },
  automation: {
    headline: 'Connect business tools with visible handoffs and failure paths.',
    audience:
      'Teams copying the same information between systems that expose usable APIs, webhooks or approved data access.',
    offer:
      'Map one repeated handoff and scope an integration with validation, retry behaviour, failure visibility and operating notes.',
    heroCta: 'Map an integration',
    finalCtaHeading: 'Map one repeated handoff',
    finalCtaCopy:
      'Name the systems, the records that move and the manual steps you want to remove. We will confirm API access, provider limits and failure handling before proposing a bounded integration.',
    problems: [
      'The same numbers are typed into two or three systems every day.',
      'Enquiries bounce between inbox, spreadsheet and CRM until someone drops one.',
      'Nightly or hourly jobs failed silently last month and went unnoticed for days.',
      'Reporting is a manual ritual of exports, joins and copy-paste.',
    ],
    deliverables: [
      'Mapped source-of-truth records and the manual steps between them',
      'Documented field mappings, validation and error handling',
      'An integration built against the agreed API or webhook contracts',
      'Tests for duplicate events, partial failures and provider outages',
      'Operational guidance describing checks, alerts and ownership',
    ],
    benefits: [
      'Less repeated entry between the tools you already use',
      'Failures that can be seen and investigated rather than silently ignored',
      'Reports that may be prepared without manual assembly',
      'A record of the agreed data flow and its failure behaviour',
    ],
    process: [
      {
        title: 'Trace the handoff',
        description:
          'We map source records, destinations, frequency, manual steps, ownership and the systems you are authorised to connect.',
      },
      {
        title: 'Confirm access and scope',
        description:
          'We check API documentation, credentials, provider limits, data fields, failure cases, exclusions, schedule and fee. Provider approval is not assumed.',
      },
      {
        title: 'Build the integration',
        description:
          'We implement the agreed mappings, validation, retries and idempotency behaviour against the approved interfaces and access.',
      },
      {
        title: 'Exercise failure cases',
        description:
          'We test representative success, duplicate, timeout and partial-failure paths and document what can and cannot be observed.',
      },
      {
        title: 'Transfer operations',
        description:
          'We hand over the agreed code, configuration guidance and operational notes. Ongoing monitoring or maintenance is included only when stated in the proposal.',
      },
    ],
    timeline: {
      range: 'Planning guide: about 2–6 weeks for one API-ready workflow.',
      context:
        'The estimate assumes working documentation, authorised access and a clearly bounded data flow. Multiple systems, provider reviews, rate limits or unclear records can extend the schedule; dates are confirmed in the written proposal.',
    },
    evidence: [],
    faqs: [
      { q: 'How is integration work priced?', a: pricingAnswer },
      {
        q: 'What is included in one automation workflow?',
        a: 'The proposal defines source and destination systems, fields, triggers, frequency, validation, retries, alerts, tests and exclusions. Extra systems or data flows are not silently included.',
      },
      {
        q: 'What access and materials are required?',
        a: 'Provide API or webhook documentation, a process walkthrough, field examples, an authorised test environment and an owner for each system. Credentials should be shared through an agreed secure channel, not in the enquiry form.',
      },
      {
        q: 'How long does a single integration take?',
        a: 'The planning guide is about 2–6 weeks for one API-ready workflow after access and scope are confirmed. Provider approval, multiple systems or review delays can extend the schedule; the proposal sets dates.',
      },
      { q: 'How are revisions or new mappings handled?', a: revisionAnswer },
      { q: 'What support is included after handover?', a: supportAnswer },
      {
        q: 'Who owns the integration and its credentials?',
        a: 'Bespoke implementation ownership transfers after full payment under the engagement terms. You retain control of provider accounts and credentials; third-party platform terms and licences continue to apply.',
      },
      {
        q: 'What happens when an API is unavailable or rate-limited?',
        a: 'We can scope timeouts, appropriate retries, idempotency, error visibility and a documented recovery path where the provider permits them. If an API or permission is unavailable, the integration cannot honestly promise that capability.',
      },
    ],
    budgetBand: '$500–$10,000+',
    budgetNote:
      'The number of systems, data-flow direction and frequency, available API access, retries and monitoring requirements shape the estimate.',
  },
  design: {
    headline: 'Give campaign assets a consistent visual direction.',
    audience:
      'Organizations and teams preparing graphics, presentations, campaign materials or interface layouts across several channels.',
    offer:
      'Create a defined set of visual assets around your audience, message, brand references and intended formats, with editable files only where agreed.',
    heroCta: 'Plan a design brief',
    finalCtaHeading: 'Give your next campaign a visual system',
    finalCtaCopy:
      'Share the audience, message, brand references, channel sizes and any must-use assets. We will agree the creative direction, deliverables, review rounds, usage rights and quote before design work begins.',
    problems: [
      'Every asset looks like it came from a different company.',
      'Campaign graphics are produced reactively, under deadline, without direction.',
      'Slide decks and one-pagers undersell work that is actually strong.',
      'Templates exist but nobody uses them consistently.',
    ],
    deliverables: [
      'Audience, reference and channel brief agreed before design begins',
      'A visual direction for palette, typography and layout',
      'Channel-specific exports for agreed social, banner, presentation or print formats',
      'Editable files where listed in the approved scope',
      'Usage notes and any agreed file or asset handover',
    ],
    benefits: [
      'Materials that feel like they belong to the same organization',
      'A clearer visual hierarchy for the message and next action',
      'Reusable direction for future work where the brief calls for it',
      'Fewer avoidable revision cycles through agreement on direction first',
    ],
    process: [
      {
        title: 'Brief the audience and use',
        description:
          'We confirm who the asset is for, what it should communicate, where it will appear and which brand materials or references must be respected.',
      },
      {
        title: 'Agree formats and quote',
        description:
          'We specify asset count, sizes, deliverable formats, revision rounds, source files, third-party materials, schedule and fee in writing.',
      },
      {
        title: 'Develop the direction',
        description:
          'We establish a visual direction and create the first agreed assets using supplied, licensed or approved materials.',
      },
      {
        title: 'Review and refine',
        description:
          'You review the work against the brief. We apply the included revisions and confirm final copy, sizes and export requirements before sign-off.',
      },
      {
        title: 'Deliver the agreed files',
        description:
          'We provide final exports and any editable files listed in scope, along with notes on use. Stock, font and platform licences remain subject to their terms.',
      },
    ],
    timeline: {
      range: 'Planning guide: about 1–3 weeks for a bounded campaign asset set.',
      context:
        'The estimate depends on asset count, formats, source material and timely feedback. Larger identity work, complex illustration or late approvals can extend it; the proposal confirms dates and revision points.',
    },
    evidence: [
      {
        title: 'Tech That Gets You — selected visual',
        note: 'An existing KERIFEM graphics portfolio item showing one campaign-style visual. It is an example of design output, not evidence of engagement performance or client results.',
        href: '/portfolio#graphics-gallery',
        image: '/graphics/tech-that-gets-you.png',
        imageAlt:
          'Tech That Gets You campaign-style design with circuit artwork and bold typography',
        imageWidth: 1080,
        imageHeight: 1350,
        caption: 'Existing graphics portfolio item · performance results not implied',
      },
    ],
    faqs: [
      { q: 'How is design work priced?', a: pricingAnswer },
      {
        q: 'What will the design scope specify?',
        a: 'It lists the asset count, sizes, formats, channels, creative direction, revision rounds, editable files and exclusions. A full rebrand or extra channel is not assumed unless included.',
      },
      {
        q: 'What materials should I provide?',
        a: 'Share the approved logo and brand guide, copy, audience, references, dimensions, examples and any photography or artwork you have permission to use. We flag missing inputs before work starts.',
      },
      {
        q: 'How long does a campaign asset set take?',
        a: 'The planning guide is about 1–3 weeks for a bounded set after the brief and source materials are ready. More assets, complex illustration or slow approvals can extend the schedule; the proposal confirms timing.',
      },
      { q: 'How many revision rounds are included?', a: revisionAnswer },
      { q: 'What support is available after final files?', a: supportAnswer },
      { q: 'Who owns the finished design files?', a: ownershipAnswer },
      {
        q: 'Will I receive editable source files and print-ready exports?',
        a: 'The agreed file formats, editability, print specifications and handover are listed in the proposal. Fonts, stock imagery and tools can have separate licences, which are not transferred by default.',
      },
    ],
    budgetBand: '$250–$499+',
    budgetNote:
      'Asset count, formats, channel sizes, editable files and the agreed revision rounds shape the estimate.',
  },
  writing: {
    headline: 'Turn source material into clear writing readers can use.',
    audience:
      'Founders, teams and product owners with useful information that needs a clear, accurate structure for readers.',
    offer:
      'Develop or refine website copy, articles, business documents or technical documentation from your source material and approved facts.',
    heroCta: 'Scope a writing brief',
    finalCtaHeading: 'Make the next document easier to follow',
    finalCtaCopy:
      'Send the intended reader, purpose, source material, target format and any review or confidentiality needs. We will define research boundaries, deliverables, review rounds and ownership in the written quote.',
    problems: [
      'Your technology is strong but the words undersell it.',
      'Website pages say what you do, not why it matters to the reader.',
      'Documentation exists but nobody outside the author can follow it.',
      'Articles get written, abandoned in drafts, and never published.',
    ],
    deliverables: [
      'Reader, action, tone and source material agreed before drafting',
      'A clear structure with scannable sections and one purpose per page',
      'Copy or documentation in the agreed site, deck, PDF or Markdown format',
      'Review and revision rounds stated in the proposal',
      'Voice, terminology or handover notes where useful to the agreed work',
    ],
    benefits: [
      'Pages that help readers understand the point and next action',
      'Technical details checked against your source material, not invented',
      'Documentation organized for the people who need to use it',
      'A draft and review path with a clear route to approval',
    ],
    process: [
      {
        title: 'Set reader, purpose and sources',
        description:
          'We agree who the work is for, what it needs to do, the source material available, the tone and the factual claims that need approval.',
      },
      {
        title: 'Define the brief and quote',
        description:
          'We specify deliverables, research boundaries, interview needs, format, review rounds, schedule, fee and confidentiality terms before drafting.',
      },
      {
        title: 'Structure and draft',
        description:
          'We organize the material and prepare a draft that follows the agreed voice and reader journey. Missing facts are flagged rather than guessed.',
      },
      {
        title: 'Review and revise',
        description:
          'You check factual details and voice, then we apply the agreed revisions and confirm the final version for approval.',
      },
      {
        title: 'Deliver and hand over',
        description:
          'We provide the final copy in the agreed format with any terminology notes. Ongoing editorial support or publishing is separate unless specified.',
      },
    ],
    timeline: {
      range: 'Planning guide: about 1–3 weeks for a bounded writing or editing brief.',
      context:
        'The estimate depends on length, source quality, research, interviews and review availability. Multi-document work or delayed approvals can extend it; the proposal confirms dates and review rounds.',
    },
    evidence: [],
    faqs: [
      { q: 'How is writing or editing priced?', a: pricingAnswer },
      {
        q: 'What kinds of documents can be included?',
        a: 'The scope may cover website copy, articles, business documents, technical guides or handover documentation. Each proposal names the deliverables, length or page set, research boundaries and exclusions.',
      },
      {
        q: 'What materials do you need from me?',
        a: 'Provide the source notes, product facts, intended readers, brand voice, references and a reviewer who can confirm details. Interviews or additional research are planned and priced in the scope.',
      },
      {
        q: 'How long does a writing brief take?',
        a: 'The planning guide is about 1–3 weeks for a bounded brief after source material and reviewers are ready. Research, interviews, larger document sets and delayed feedback may extend it; dates are agreed in writing.',
      },
      { q: 'How are edits and revision rounds handled?', a: revisionAnswer },
      { q: 'Is ongoing editorial support included?', a: supportAnswer },
      { q: 'Who owns the final copy and drafts?', a: ownershipAnswer },
      {
        q: 'How do you keep technical writing accurate?',
        a: 'We verify claims against the source material, documentation or subject-matter review you provide. Unknown specifications, outcomes and performance figures are flagged for confirmation, not invented; you approve final factual claims.',
      },
    ],
    budgetBand: '$250–$499+',
    budgetNote:
      'Length, research, source material, final format and the agreed revision rounds shape the estimate.',
  },
  training: {
    headline: 'Build a practical tech skill by completing a real task.',
    audience:
      'Individuals or teams learning a specific programming, web, database or digital-productivity skill.',
    offer:
      'Plan live, guided practice around your current level, the tools you use and a learning outcome agreed before sessions begin.',
    heroCta: 'Plan a training session',
    finalCtaHeading: 'Plan a practical learning goal',
    finalCtaCopy:
      'Tell us the topic, learner experience, preferred format and a task you would like to practise. We will propose the session plan, schedule, materials, fee and any access requirements for approval.',
    problems: [
      'Your team bought tools and only scratches the surface.',
      'One person knows the system; when they leave, nobody can operate it.',
      'Generic courses do not map to your stack or your records.',
      'You want practical capability, not certificates to hang up.',
    ],
    deliverables: [
      'A skills baseline and learning goal agreed with the learner or team',
      'A learning plan tied to practical tasks',
      'Live demonstrations, guided practice and review of learner work',
      'Exercises and reference notes listed in the agreed scope',
      'A final review against the agreed learning outcome',
    ],
    benefits: [
      'Practice tied to the learner’s work and current skill level',
      'A clearer path for teams to share knowledge of tools and processes',
      'Exercises learners can revisit after the sessions',
      'A record of the topics covered and the outcome reviewed',
    ],
    process: [
      {
        title: 'Set the learning goal',
        description:
          'We discuss current experience, target skills, learner count, available devices and the practical task the sessions should support.',
      },
      {
        title: 'Plan and schedule',
        description:
          'We agree session count and length, format, topics, materials, access needs, schedule, fees and cancellation expectations in writing.',
      },
      {
        title: 'Demonstrate and practise',
        description:
          'Sessions combine short explanations, guided exercises and questions, with examples adjusted to the agreed level and tools.',
      },
      {
        title: 'Review progress',
        description:
          'We review practice work against the learning goal and identify topics that need clarification within the agreed sessions.',
      },
      {
        title: 'Wrap up and plan next steps',
        description:
          'You receive the included exercises or notes and a summary of topics covered. Further tutoring or follow-up sessions are arranged separately unless included.',
      },
    ],
    timeline: {
      range: 'Planning guide: about 1–4 weeks for a short sequence of scheduled sessions.',
      context:
        'The window depends on learner availability, session count, preparation and access to the agreed tools. Longer cohorts or timetable changes need a separate schedule; dates are confirmed in the approved written plan.',
    },
    evidence: [],
    faqs: [
      { q: 'How is training or tutoring priced?', a: pricingAnswer },
      {
        q: 'What is included in the learning plan?',
        a: 'The proposal states topics, learner count, session length and format, exercises or materials, review points and exclusions. A certificate, exam preparation or extra sessions are included only if expressly agreed.',
      },
      {
        q: 'What should learners prepare?',
        a: 'Share current experience, goals, the task to practise, available devices and any accessibility or scheduling needs. We agree required software or accounts before the first session.',
      },
      {
        q: 'How long does a short training sequence take?',
        a: 'The planning guide is about 1–4 weeks depending on session count and availability. The number and length of sessions are agreed in the proposal, and schedule changes can move the dates.',
      },
      { q: 'Can the pace or exercises be revised?', a: revisionAnswer },
      { q: 'Is follow-up support included?', a: supportAnswer },
      {
        q: 'Who owns the exercises and learning materials?',
        a: 'Ownership of bespoke materials transfers after full payment under the engagement terms. Third-party tools, libraries and learning materials remain under their own licences; redistribution rights are agreed separately.',
      },
      {
        q: 'What setup is needed for remote technical training?',
        a: 'We agree the software, accounts, internet access, sample project and screen-sharing approach in advance. You keep control of your accounts and credentials; no learner should share passwords in the enquiry form or a public session.',
      },
    ],
    budgetBand: '$100–$299+',
    budgetNote:
      'Learner count, topics, session length, schedule and any practice materials shape the estimate.',
  },
};
