/**
 * Unit checks for the deterministic GrowthOS intelligence layer.
 * Run: tsx scripts/intelligence-check.ts
 */
import {
  analyzeCampaignPerformance,
  recommendFollowUps,
  buildBusinessPerformanceSummary,
  INTELLIGENCE_DISCLAIMER,
} from '../lib/growth/intelligence';

let passed = 0;
let failed = 0;
const check = (name: string, condition: boolean) => {
  if (condition) {
    passed += 1;
    console.log(`  ✔ ${name}`);
  } else {
    failed += 1;
    console.error(`  ✘ ${name}`);
  }
};

const NOW = new Date('2026-11-30T12:00:00Z');

console.log('— Campaign performance analysis —');
const empty = analyzeCampaignPerformance([], NOW);
check('empty rows → zero totals', empty.totalEnquiries === 0 && empty.insights.length === 1);
check('empty rows → honest zero insight', empty.insights[0].confidence === 'high');
check('empty rows → neutral tone', empty.insights[0].tone === 'neutral');

const allUntagged = analyzeCampaignPerformance(
  [
    {
      campaign: '(direct / untagged)',
      enquiries: 5,
      first_enquiry_at: '2026-11-01T00:00:00Z',
      last_enquiry_at: '2026-11-20T00:00:00Z',
    },
  ],
  NOW,
);
check(
  'all untagged → watch insight',
  allUntagged.insights.some((i) => i.tone === 'watch' && /untagged/.test(i.title)),
);
check('all untagged → share is 1', allUntagged.untaggedShare === 1);
check(
  'all untagged → no positive campaign claim',
  !allUntagged.insights.some((i) => i.tone === 'positive'),
);

const mixed = analyzeCampaignPerformance(
  [
    {
      campaign: 'e2e_launch',
      enquiries: 4,
      first_enquiry_at: '2026-11-10T00:00:00Z',
      last_enquiry_at: '2026-11-25T00:00:00Z',
    },
    {
      campaign: 'linkedin_q4',
      enquiries: 3,
      first_enquiry_at: '2026-11-05T00:00:00Z',
      last_enquiry_at: '2026-11-22T00:00:00Z',
    },
    {
      campaign: '(direct / untagged)',
      enquiries: 1,
      first_enquiry_at: '2026-11-02T00:00:00Z',
      last_enquiry_at: '2026-11-02T00:00:00Z',
    },
  ],
  NOW,
);
check('mixed → totals correct', mixed.totalEnquiries === 8 && mixed.taggedEnquiries === 7);
check(
  'mixed → strongest campaign identified',
  mixed.insights.some((i) => i.tone === 'positive' && /e2e_launch/.test(i.title)),
);
check(
  'mixed → multi-source insight present',
  mixed.insights.some((i) => /More than one tagged source/.test(i.title)),
);
check(
  'mixed → untagged minority reported',
  mixed.insights.some((i) => /untagged/.test(i.title) && i.tone === 'neutral'),
);

const stale = analyzeCampaignPerformance(
  [
    {
      campaign: 'old_push',
      enquiries: 2,
      first_enquiry_at: '2026-08-01T00:00:00Z',
      last_enquiry_at: '2026-08-15T00:00:00Z',
    },
  ],
  NOW,
);
check(
  'stale attribution → 60+ days watch',
  stale.insights.some((i) => i.tone === 'watch' && /No new tagged enquiries/.test(i.title)),
);

const small = analyzeCampaignPerformance(
  [
    {
      campaign: 'tiny',
      enquiries: 1,
      first_enquiry_at: '2026-11-28T00:00:00Z',
      last_enquiry_at: '2026-11-28T00:00:00Z',
    },
  ],
  NOW,
);
check(
  'single-enquiry campaign → low confidence, not a victory lap',
  small.insights.some((i) => i.confidence === 'low'),
);

console.log('— Follow-up recommendations —');
const followUps = recommendFollowUps({
  now: NOW,
  tasks: [
    { title: 'Overdue review', due_date: '2026-11-20', status: 'open' },
    { title: 'Due today or tomorrow', due_date: '2026-12-01', status: 'open' },
    { title: 'Due this week', due_date: '2026-12-05', status: 'open' },
    { title: 'Done task ignored', due_date: '2026-11-01', status: 'done' },
    { title: 'Far-future task excluded', due_date: '2027-06-01', status: 'open' },
    { title: 'No due date', due_date: null, status: 'open' },
  ],
  retentionReviews: [
    { review_on: '2026-11-25', project_name: 'Website rebuild', next_action: 'Book review call' },
    { review_on: '2026-12-08', project_name: 'Growth work', next_action: '' },
    { review_on: '2027-03-01', project_name: 'Far future', next_action: '' },
  ],
  proposals: [
    {
      title: 'Slow proposal',
      status: 'sent',
      updated_at: '2026-11-10T00:00:00Z',
      valid_until: null,
    },
    {
      title: 'Expired proposal',
      status: 'sent',
      updated_at: '2026-11-01T00:00:00Z',
      valid_until: '2026-11-20',
    },
    {
      title: 'Fresh proposal ignored',
      status: 'sent',
      updated_at: '2026-11-29T00:00:00Z',
      valid_until: null,
    },
    {
      title: 'Accepted proposal ignored',
      status: 'accepted',
      updated_at: '2026-11-01T00:00:00Z',
      valid_until: '2026-11-01',
    },
    {
      title: 'Draft ignored',
      status: 'draft',
      updated_at: '2026-11-01T00:00:00Z',
      valid_until: null,
    },
  ],
});
check('done tasks excluded', !followUps.some((f) => /Done task/.test(f.title)));
check('far-future task excluded', !followUps.some((f) => /Far-future/.test(f.title)));
check(
  'overdue task recommended as high priority',
  followUps.some(
    (f) => /Overdue review/.test(f.title) && f.priority === 'high' && (f.daysOverdue ?? 0) > 0,
  ),
);
check(
  'no-due-date task surfaced as low priority',
  followUps.some((f) => /No due date/.test(f.title) && f.priority === 'low'),
);
check(
  'overdue retention review recommended',
  followUps.some((f) => /Retention review overdue/.test(f.title) && f.priority === 'high'),
);
check(
  'near-term retention review recommended',
  followUps.some((f) => /Retention review due/.test(f.title) && f.priority === 'normal'),
);
check('far-future retention review excluded', !followUps.some((f) => /Far future/.test(f.title)));
check(
  'stale sent proposal recommended',
  followUps.some((f) => /Slow proposal/.test(f.title) && f.priority === 'high'),
);
check(
  'expired proposal recommended with date evidence',
  followUps.some((f) => /Expired proposal/.test(f.title) && /valid-until/.test(f.detail)),
);
check('fresh sent proposal not recommended', !followUps.some((f) => /Fresh/.test(f.title)));
check('accepted proposal not recommended', !followUps.some((f) => /Accepted/.test(f.title)));
check('draft proposal not recommended', !followUps.some((f) => /Draft/.test(f.title)));
check('high priority items sort first', followUps[0].priority === 'high');
check(
  'every recommendation carries evidence',
  followUps.every((f) => f.detail.length > 10),
);

const noInputs = recommendFollowUps({ now: NOW });
check('no inputs → no fabricated recommendations', noInputs.length === 0);

console.log('— Business performance summary —');
const full = buildBusinessPerformanceSummary({
  periodLabel: 'June 2026',
  enquiries: 12,
  proposalsSent: 4,
  proposalsAccepted: 2,
  activeProjects: 3,
  completedProjects: 1,
  retentionReviewsDue: 2,
  website: { pageviews: 480, sessions: 210, conversions: 5 },
  pipelineValue: { currency: 'USD', indicativeMin: 5000, indicativeMax: 18000 },
});
check(
  'full data → headline mentions recorded figures',
  /Recorded performance for June 2026/.test(full.headline) && /12 enquir/.test(full.headline),
);
check('full data → no gaps', full.gaps.length === 0 && full.confidence === 'high');
check(
  'full data → acceptance rate computed',
  full.lines.some((l) => /50% of sent proposals/.test(l.text)),
);
check(
  'full data → indicative labelling present',
  full.lines.some((l) => /Indicative ranges, not committed revenue/.test(l.text)),
);

const partial = buildBusinessPerformanceSummary({ periodLabel: 'last 30 days', enquiries: 3 });
check(
  'partial data → gaps listed honestly',
  partial.gaps.includes('proposals sent') && partial.gaps.includes('website analytics'),
);
check('partial data → not high confidence', partial.confidence !== 'high');
check(
  'partial data → no invented website numbers',
  !partial.lines.some((l) => l.heading === 'Website'),
);

const zero = buildBusinessPerformanceSummary({ periodLabel: 'last 30 days' });
check('empty data → honest empty headline', /No recorded performance data/.test(zero.headline));
check('empty data → low confidence', zero.confidence === 'low');
check('empty data → zero lines of invented metrics', zero.lines.length === 0);

const zeroSent = buildBusinessPerformanceSummary({
  periodLabel: 'p',
  proposalsSent: 0,
  proposalsAccepted: 0,
});
check(
  'zero proposals sent → no division-by-zero artefact',
  !zeroSent.lines.some((l) => /NaN|Infinity/.test(l.text)),
);

check('disclaimer states advisory-only nature', /Advisory only/.test(INTELLIGENCE_DISCLAIMER));

console.log(`\n${passed} passed, ${failed} failure(s)`);
process.exit(failed === 0 ? 0 : 1);
