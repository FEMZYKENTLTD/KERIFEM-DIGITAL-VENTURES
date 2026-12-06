/**
 * Retention classification (daily / weekly / monthly recovery points).
 * Pure functions — unit-tested without any I/O.
 *
 * Policy (owner-configurable via workflow env / CLI flags):
 *   - keep every backup younger than DAILY_KEEP_DAYS (default 7)
 *   - keep the newest backup per ISO week for WEEKLY_KEEP_WEEKS (default 4)
 *   - keep the newest backup per calendar month for MONTHLY_KEEP_MONTHS (default 12)
 *   - NEVER expire the newest verified backup; if none is verified, keep the
 *     absolute newest and report a warning.
 *   - never expire backups younger than daily window regardless of verification
 */

export const DEFAULT_POLICY = Object.freeze({
  dailyKeepDays: 7,
  weeklyKeepWeeks: 4,
  monthlyKeepMonths: 12,
});

function startOfUtcDay(d) {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/** ISO-week key like "2026-W49" (UTC). */
export function isoWeekKey(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7; // Mon=1..Sun=7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum); // nearest Thursday
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function monthKey(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Classify backups.
 * @param {Array<{name:string, createdAt:string|Date, verified?:boolean}>} backups
 * @param {typeof DEFAULT_POLICY} policy
 * @param {Date} now
 * @returns {{keep:Array, expire:Array, protected:string|null, warnings:string[]}}
 */
export function classifyRetention(backups, policy = DEFAULT_POLICY, now = new Date()) {
  const warnings = [];
  const items = backups
    .map((b) => ({ ...b, date: b.createdAt instanceof Date ? b.createdAt : new Date(b.createdAt) }))
    .filter((b) => !Number.isNaN(b.date.getTime()))
    .sort((a, b) => b.date - a.date); // newest first

  if (items.length === 0) {
    return { keep: [], expire: [], protected: null, warnings: ['no backups found'] };
  }

  const newestVerified = items.find((b) => b.verified === true) ?? null;
  const newestAny = items[0];
  const protectedItem = newestVerified ?? newestAny;
  if (!newestVerified) {
    warnings.push(
      `No verified backup found; protecting the absolute newest backup (${newestAny.name}). Verify it before any deletion.`,
    );
  }

  const nowMs = now.getTime();
  const dayMs = 86400000;
  const keep = new Map(); // name -> reason

  // 1) newest verified is always kept
  if (protectedItem)
    keep.set(
      protectedItem.name,
      protectedItem === newestVerified ? 'newest-verified' : 'newest-unverified-fallback',
    );

  // 2) daily window
  for (const b of items) {
    if (nowMs - b.date.getTime() <= policy.dailyKeepDays * dayMs) {
      keep.set(b.name, keep.get(b.name) ?? 'daily-window');
    }
  }

  // 3) weekly: newest per ISO week for N weeks
  const weeklyCutoff = nowMs - policy.weeklyKeepWeeks * 7 * dayMs;
  const seenWeek = new Map();
  for (const b of items) {
    if (b.date.getTime() < weeklyCutoff) continue;
    const wk = isoWeekKey(b.date);
    if (!seenWeek.has(wk)) {
      seenWeek.set(wk, b);
      keep.set(b.name, keep.get(b.name) ?? `weekly:${wk}`);
    }
  }

  // 4) monthly: newest per calendar month for N months
  const monthlyCutoff = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - policy.monthlyKeepMonths, 1),
  );
  const seenMonth = new Map();
  for (const b of items) {
    if (b.date < monthlyCutoff) continue;
    const mo = monthKey(b.date);
    if (!seenMonth.has(mo)) {
      seenMonth.set(mo, b);
      keep.set(b.name, keep.get(b.name) ?? `monthly:${mo}`);
    }
  }

  const keepArr = items
    .filter((b) => keep.has(b.name))
    .map((b) => ({ ...b, reason: keep.get(b.name) }));
  const expireArr = items
    .filter((b) => !keep.has(b.name))
    .map((b) => ({ ...b, reason: 'expired' }));

  // Safety invariants
  if (protectedItem && expireArr.some((b) => b.name === protectedItem.name)) {
    throw new Error('retention invariant violated: protected backup would be expired');
  }
  if (keepArr.length === 0) {
    throw new Error('retention invariant violated: nothing would be kept');
  }
  return { keep: keepArr, expire: expireArr, protected: protectedItem?.name ?? null, warnings };
}
