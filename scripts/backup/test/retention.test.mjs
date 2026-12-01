/** Unit tests: retention classification. Pure functions, no I/O. */
import assert from 'node:assert';
import { classifyRetention, DEFAULT_POLICY, isoWeekKey } from '../lib/retention.mjs';

const now = new Date('2026-12-01T00:00:00Z');
const day = 86400000;
const at = (offsetDays) => new Date(now.getTime() - offsetDays * day);

// 20 backups spread across 200 days; newest is verified.
const backups = [];
backups.push({ name: 'recent-3d.kern', createdAt: at(3).toISOString(), verified: false });
for (let i = 0; i < 20; i += 1) {
  backups.push({
    name: `backup-${String(i).padStart(2, '0')}.kern`,
    createdAt: at(i * 10).toISOString(),
    verified: i === 0,
  });
}
const {
  keep,
  expire,
  protected: protectedName,
  warnings,
} = classifyRetention(backups, DEFAULT_POLICY, now);
assert.equal(protectedName, 'backup-00.kern');
assert.ok(
  keep.some((b) => b.name === 'backup-00.kern'),
  'newest verified is kept',
);
assert.ok(!expire.some((b) => b.name === 'backup-00.kern'), 'protected backup is never expired');
assert.ok(
  keep.some((b) => b.reason === 'daily-window'),
  'daily window keeps recent backups',
);
assert.ok(
  keep.some((b) => String(b.reason).startsWith('monthly:')),
  'monthly recovery points kept',
);
assert.equal(warnings.length, 0);

// No verified backups: newest is protected, warning raised, nothing expired silently.
const unverified = [
  { name: 'old.kern', createdAt: at(30).toISOString(), verified: false },
  { name: 'new.kern', createdAt: at(1).toISOString(), verified: false },
];
const r2 = classifyRetention(unverified, DEFAULT_POLICY, now);
assert.equal(r2.protected, 'new.kern');
assert.ok(r2.warnings.some((w) => w.includes('No verified backup')));
assert.ok(r2.keep.some((b) => b.name === 'new.kern'));

// All within daily window: everything kept.
const recent = Array.from({ length: 5 }, (_, i) => ({
  name: `r${i}.kern`,
  createdAt: at(i).toISOString(),
  verified: true,
}));
const r3 = classifyRetention(recent, DEFAULT_POLICY, now);
assert.equal(r3.expire.length, 0);

// Empty input is a warning, not a crash.
const r4 = classifyRetention([], DEFAULT_POLICY, now);
assert.equal(r4.keep.length, 0);
assert.ok(r4.warnings.includes('no backups found'));

// ISO week key is stable and zero-padded.
assert.match(isoWeekKey(now), /^2026-W\d{2}$/);

// Invariant: protected never appears in expire even under a hostile policy window.
const hostile = { dailyKeepDays: 0, weeklyKeepWeeks: 0, monthlyKeepMonths: 0 };
const r5 = classifyRetention(backups, hostile, now);
assert.ok(r5.keep.some((b) => b.name === 'backup-00.kern'));
assert.ok(!r5.expire.some((b) => b.name === 'backup-00.kern'));

console.log('retention.test OK');
