/**
 * Deterministic GrowthOS intelligence.
 *
 * Every function here is pure and reproducible: the same recorded inputs always
 * produce the same output. No network, no database, no model provider, no paid
 * API. Anything that cannot be computed from real recorded data is reported as
 * "not measured" — never estimated or invented. Consequential actions (sending
 * a message, changing a stage) always belong to the owner; these outputs are
 * advisory inputs to an owner decision, not decisions.
 */

export type Confidence = 'high' | 'medium' | 'low';

export const INTELLIGENCE_DISCLAIMER =
  'Deterministic analysis of recorded data. Advisory only — no action is taken, nothing is sent, and no stage changes without the owner. Confidence reflects data completeness, not certainty about outcomes.';

const DAY_MS = 24 * 60 * 60 * 1000;
const parseDate = (value: string | null | undefined): Date | null => {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};
const daysBetween = (from: Date, to: Date) => Math.floor((to.getTime() - from.getTime()) / DAY_MS);

// ---------------------------------------------------------------------------
// Campaign performance analysis
// ---------------------------------------------------------------------------

export type CampaignRow = {
  campaign: string;
  enquiries: number;
  first_enquiry_at: string | null;
  last_enquiry_at: string | null;
};
export type CampaignInsight = {
  tone: 'positive' | 'neutral' | 'watch';
  title: string;
  detail: string;
  confidence: Confidence;
};
export type CampaignAnalysis = {
  totalEnquiries: number;
  taggedEnquiries: number;
  untaggedEnquiries: number;
  untaggedShare: number;
  insights: CampaignInsight[];
};

const UNTAGGED = '(direct / untagged)';

export function analyzeCampaignPerformance(
  rows: CampaignRow[],
  now: Date = new Date(),
): CampaignAnalysis {
  const insights: CampaignInsight[] = [];
  const clean = rows
    .map((r) => ({ ...r, enquiries: Number(r.enquiries) || 0 }))
    .filter((r) => r.enquiries > 0);
  const total = clean.reduce((sum, r) => sum + r.enquiries, 0);
  const untagged = clean.find((r) => r.campaign === UNTAGGED)?.enquiries ?? 0;
  const taggedRows = clean.filter((r) => r.campaign !== UNTAGGED);
  const tagged = taggedRows.reduce((sum, r) => sum + r.enquiries, 0);
  const untaggedShare = total > 0 ? untagged / total : 0;

  if (total === 0) {
    insights.push({
      tone: 'neutral',
      title: 'No attributable enquiries yet',
      detail:
        'Nothing has been recorded with attribution data. Tag outbound links with UTM parameters (source / medium / campaign) and future enquiries will attribute automatically.',
      confidence: 'high',
    });
    return {
      totalEnquiries: 0,
      taggedEnquiries: 0,
      untaggedEnquiries: 0,
      untaggedShare: 0,
      insights,
    };
  }

  if (untagged > tagged) {
    insights.push({
      tone: 'watch',
      title: `Most enquiries arrive untagged (${untagged} of ${total})`,
      detail:
        'Majority of recorded enquiries carry no UTM campaign. Campaign ROI cannot be assessed for this traffic. Add UTM parameters to every link you place (social, email signature, directories) to make attribution meaningful.',
      confidence: 'high',
    });
  } else if (untagged > 0) {
    insights.push({
      tone: 'neutral',
      title: `${untagged} of ${total} enquiries are untagged`,
      detail:
        'Some traffic bypasses tagging (direct visits, shared links, dark social). Untagged volume is expected to be non-zero; monitor the share over time rather than per enquiry.',
      confidence: 'high',
    });
  }

  const top = [...taggedRows].sort((a, b) => b.enquiries - a.enquiries);
  if (top.length > 0) {
    const best = top[0];
    if (best.enquiries >= 3) {
      insights.push({
        tone: 'positive',
        title: `Strongest tagged campaign: ${best.campaign}`,
        detail: `${best.enquiries} recorded enquir${best.enquiries === 1 ? 'y' : 'ies'} attributed to “${best.campaign}”. This reflects first-touch UTM at enquiry time — an association, not proof the campaign caused the enquiry.`,
        confidence: 'medium',
      });
    } else {
      insights.push({
        tone: 'neutral',
        title: `Best-tagged campaign so far: ${best.campaign}`,
        detail: `${best.enquiries} attributed enquir${best.enquiries === 1 ? 'y' : 'ies'}. With small volumes this ranking will move easily — treat it as direction, not conclusion.`,
        confidence: 'low',
      });
    }
    const meaningful = top.filter((r) => r.enquiries / total >= 0.25);
    if (meaningful.length >= 2) {
      insights.push({
        tone: 'neutral',
        title: 'More than one tagged source contributing',
        detail: `${meaningful.map((r) => `${r.campaign} (${r.enquiries})`).join(', ')} each account for at least a quarter of recorded enquiries. A portfolio of working sources reduces dependence on any single channel.`,
        confidence: 'medium',
      });
    }
  }

  const lastSeen = top
    .map((r) => parseDate(r.last_enquiry_at))
    .filter((d): d is Date => Boolean(d))
    .sort((a, b) => b.getTime() - a.getTime())[0];
  if (lastSeen && daysBetween(lastSeen, now) >= 60) {
    insights.push({
      tone: 'watch',
      title: `No new tagged enquiries in ${daysBetween(lastSeen, now)} days`,
      detail:
        'The most recent tagged enquiry is over 60 days old. Either tagged activity stopped or tagging did. Check placement of campaign links and the analytics dashboard for untagged traffic.',
      confidence: 'medium',
    });
  }

  return {
    totalEnquiries: total,
    taggedEnquiries: tagged,
    untaggedEnquiries: untagged,
    untaggedShare,
    insights,
  };
}

// ---------------------------------------------------------------------------
// Follow-up recommendations
// ---------------------------------------------------------------------------

export type FollowUpSource = 'task' | 'retention' | 'proposal';
export type FollowUpRecommendation = {
  source: FollowUpSource;
  title: string;
  detail: string;
  due: string | null;
  daysOverdue: number | null;
  priority: 'high' | 'normal' | 'low';
  confidence: Confidence;
};
export type FollowUpInput = {
  now?: Date;
  tasks?: Array<{ title: string; due_date: string | null; status: string }>;
  retentionReviews?: Array<{
    review_on: string;
    project_name?: string | null;
    next_action?: string | null;
  }>;
  proposals?: Array<{
    title: string;
    status: string;
    updated_at: string | null;
    valid_until?: string | null;
  }>;
};

const PRIORITY_ORDER = { high: 0, normal: 1, low: 2 } as const;

export function recommendFollowUps(input: FollowUpInput): FollowUpRecommendation[] {
  const now = input.now ?? new Date();
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const out: FollowUpRecommendation[] = [];

  for (const task of input.tasks ?? []) {
    if (task.status === 'done') continue;
    const due = parseDate(task.due_date);
    if (!due) {
      out.push({
        source: 'task',
        title: task.title,
        detail: 'Open task with no due date — assign one so it cannot silently age.',
        due: null,
        daysOverdue: null,
        priority: 'low',
        confidence: 'high',
      });
      continue;
    }
    const overdue = daysBetween(due, todayStart);
    if (overdue > 0) {
      out.push({
        source: 'task',
        title: task.title,
        detail: `Based on due date ${task.due_date} — ${overdue} day${overdue === 1 ? '' : 's'} overdue.`,
        due: task.due_date,
        daysOverdue: overdue,
        priority: 'high',
        confidence: 'high',
      });
    } else if (overdue >= -3) {
      out.push({
        source: 'task',
        title: task.title,
        detail: `Based on due date ${task.due_date} — due within ${-overdue} day${-overdue === 1 ? '' : 's'}.`,
        due: task.due_date,
        daysOverdue: 0,
        priority: 'normal',
        confidence: 'high',
      });
    } else if (overdue >= -7) {
      out.push({
        source: 'task',
        title: task.title,
        detail: `Based on due date ${task.due_date} — due this week.`,
        due: task.due_date,
        daysOverdue: 0,
        priority: 'low',
        confidence: 'high',
      });
    }
  }

  for (const review of input.retentionReviews ?? []) {
    const date = parseDate(review.review_on);
    if (!date) continue;
    const overdue = daysBetween(date, todayStart);
    const label = review.project_name ? `“${review.project_name}”` : 'a delivered project';
    if (overdue > 0) {
      out.push({
        source: 'retention',
        title: `Retention review overdue for ${label}`,
        detail: `Based on scheduled review date ${review.review_on}${
          review.next_action ? ` — planned action: ${review.next_action}` : ''
        }. ${overdue} day${overdue === 1 ? '' : 's'} overdue.`,
        due: review.review_on,
        daysOverdue: overdue,
        priority: 'high',
        confidence: 'high',
      });
    } else if (overdue >= -14) {
      out.push({
        source: 'retention',
        title: `Retention review due for ${label}`,
        detail: `Based on scheduled review date ${review.review_on}${
          review.next_action ? ` — planned action: ${review.next_action}` : ''
        }. Scheduled within the next two weeks.`,
        due: review.review_on,
        daysOverdue: 0,
        priority: 'normal',
        confidence: 'high',
      });
    }
  }

  for (const proposal of input.proposals ?? []) {
    if (proposal.status !== 'sent') continue;
    const updated = parseDate(proposal.updated_at);
    const validUntil = parseDate(proposal.valid_until ?? null);
    if (validUntil && daysBetween(validUntil, todayStart) > 0) {
      out.push({
        source: 'proposal',
        title: `Proposal validity lapsed: ${proposal.title}`,
        detail: `Based on valid-until date ${proposal.valid_until}. Confirm whether the client still intends to proceed before doing more work on scope.`,
        due: proposal.valid_until ?? null,
        daysOverdue: daysBetween(validUntil, todayStart),
        priority: 'high',
        confidence: 'high',
      });
      continue;
    }
    if (updated) {
      const age = daysBetween(updated, now);
      if (age >= 7) {
        out.push({
          source: 'proposal',
          title: `No recorded response to ${proposal.title}`,
          detail: `Based on last update ${age} day${age === 1 ? '' : 's'} ago and status “sent”. A short, human check-in is reasonable; do not automate it.`,
          due: null,
          daysOverdue: null,
          priority: 'high',
          confidence: 'medium',
        });
      }
    }
  }

  return out
    .sort(
      (a, b) =>
        PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] ||
        (a.due ?? '9999').localeCompare(b.due ?? '9999'),
    )
    .slice(0, 12);
}

// ---------------------------------------------------------------------------
// Business performance summary
// ---------------------------------------------------------------------------

export type BusinessSummaryInput = {
  periodLabel: string;
  enquiries?: number | null;
  proposalsSent?: number | null;
  proposalsAccepted?: number | null;
  activeProjects?: number | null;
  completedProjects?: number | null;
  retentionReviewsDue?: number | null;
  website?: { pageviews: number; sessions: number; conversions: number } | null;
  pipelineValue?: { currency: string; indicativeMin: number; indicativeMax: number } | null;
};
export type BusinessSummaryLine = { heading: string; text: string };
export type BusinessPerformanceSummary = {
  headline: string;
  lines: BusinessSummaryLine[];
  gaps: string[];
  confidence: Confidence;
};

export function buildBusinessPerformanceSummary(
  input: BusinessSummaryInput,
): BusinessPerformanceSummary {
  const lines: BusinessSummaryLine[] = [];
  const gaps: string[] = [];
  const measured: boolean[] = [];
  const track = (value: number | null | undefined): number | null => {
    const ok = typeof value === 'number' && Number.isFinite(value);
    measured.push(ok);
    return ok ? (value as number) : null;
  };

  const enquiries = track(input.enquiries);
  const sent = track(input.proposalsSent);
  const accepted = track(input.proposalsAccepted);
  const active = track(input.activeProjects);
  const completed = track(input.completedProjects);
  const retention = track(input.retentionReviewsDue);
  const websiteMeasured = input.website != null;
  measured.push(websiteMeasured);
  const pipelineMeasured = input.pipelineValue != null;
  measured.push(pipelineMeasured);

  if (enquiries !== null) {
    lines.push({
      heading: 'Enquiries received',
      text: `${enquiries} enquir${enquiries === 1 ? 'y' : 'ies'} recorded. This counts what was captured, not total demand.`,
    });
  } else {
    gaps.push('enquiries');
  }

  if (sent !== null || accepted !== null) {
    const rate =
      sent !== null && accepted !== null && sent > 0
        ? ` Acceptance rate: ${Math.round((accepted / sent) * 100)}% of sent proposals.`
        : '';
    lines.push({
      heading: 'Proposals',
      text: `${sent ?? 'Not measured'} sent · ${accepted ?? 'Not measured'} accepted.${rate} Indicative ranges only — proposals are not quotes.`,
    });
  }
  if (sent === null) gaps.push('proposals sent');
  if (accepted === null) gaps.push('proposals accepted');

  if (active !== null || completed !== null) {
    lines.push({
      heading: 'Delivery',
      text: `${active ?? 'Not measured'} active project${active === 1 ? '' : 's'} · ${completed ?? 'Not measured'} completed in the period.`,
    });
  }
  if (active === null) gaps.push('active projects');
  if (completed === null) gaps.push('completed projects');

  if (retention !== null) {
    lines.push({
      heading: 'Retention',
      text: `${retention} retention review${retention === 1 ? '' : 's'} due. Past clients are the cheapest pipeline that exists — do not let these lapse silently.`,
    });
  } else {
    gaps.push('retention reviews');
  }

  if (input.website) {
    const { pageviews, sessions, conversions } = input.website;
    lines.push({
      heading: 'Website',
      text: `${pageviews} page view${pageviews === 1 ? '' : 's'} across ${sessions} session${sessions === 1 ? '' : 's'} · ${conversions} conversion event${conversions === 1 ? '' : 's'} (forms submitted).`,
    });
  } else {
    gaps.push('website analytics');
  }

  if (input.pipelineValue) {
    const { currency, indicativeMin, indicativeMax } = input.pipelineValue;
    lines.push({
      heading: 'Open pipeline (indicative)',
      text: `${currency} ${indicativeMin.toLocaleString()}–${indicativeMax.toLocaleString()} across open opportunities. Indicative ranges, not committed revenue.`,
    });
  } else {
    gaps.push('pipeline value');
  }

  const measuredCount = measured.filter(Boolean).length;
  const confidence: Confidence =
    gaps.length === 0 ? 'high' : measuredCount >= Math.ceil(measured.length / 2) ? 'medium' : 'low';

  const known = [
    enquiries !== null ? `${enquiries} enquir${enquiries === 1 ? 'y' : 'ies'}` : null,
    sent !== null ? `${sent} proposal${sent === 1 ? '' : 's'} sent` : null,
    accepted !== null ? `${accepted} accepted` : null,
    active !== null ? `${active} active project${active === 1 ? '' : 's'}` : null,
  ].filter(Boolean);

  const headline =
    known.length > 0
      ? `Recorded performance for ${input.periodLabel}: ${known.join(' · ')}.`
      : `No recorded performance data for ${input.periodLabel} yet — this summary stays empty rather than invent numbers.`;

  return { headline, lines, gaps, confidence };
}
