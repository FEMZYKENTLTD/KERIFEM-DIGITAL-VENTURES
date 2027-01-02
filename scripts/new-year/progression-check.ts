/**
 * THE YEAR WE MADE IT. — Targeted tests for the chapter progression engine
 * and the fixed production copy.
 *
 * The progression engine is a pure, framework-agnostic state machine, so these
 * tests exercise the real unlocking rules (sequential completion, no skipping,
 * revisits, December → finale, replay) plus the approved prayer/dedication
 * wording that must be preserved exactly.
 *
 * Run: npm run test:new-year
 */
import assert from 'node:assert/strict';
import {
  CHAPTERS,
  CHAPTER_COUNT,
  SHARED_PRAYER,
  FAMILY_DEDICATION,
  EXPERIENCE_SHARE_URL,
} from '../../lib/new-year/chapters';
import {
  INITIAL_STATE,
  experienceReducer,
  isChapterUnlocked,
  isChapterComplete,
  getProgress,
  shouldAutoEnterFinale,
  validateChapters,
  type ExperienceAction,
  type ExperienceState,
} from '../../lib/new-year/experience-state';

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
const test = (name: string, fn: () => void) => {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, detail: err instanceof Error ? err.message : String(err) });
  }
};

function run(state: ExperienceState, action: ExperienceAction): ExperienceState {
  return experienceReducer(state, action);
}

// --- chapter data integrity -------------------------------------------------
test('chapter list is well-formed and sequential', () => {
  assert.equal(CHAPTER_COUNT, 12);
  assert.equal(CHAPTERS.length, 12);
  assert.equal(validateChapters().ok, true);
  for (let i = 0; i < CHAPTERS.length; i++) {
    assert.equal(CHAPTERS[i].id, i + 1, `chapter ${i} id`);
    assert.ok(CHAPTERS[i].name.length > 0);
    assert.ok(CHAPTERS[i].headline.length > 0);
    assert.ok(CHAPTERS[i].narrative.length > 0);
    assert.ok(CHAPTERS[i].theme.length > 0);
    assert.ok(CHAPTERS[i].visual.sky.length === 2);
  }
});

test('every chapter has a unique interaction kind', () => {
  const kinds = new Set(CHAPTERS.map((c) => c.interaction));
  assert.equal(kinds.size, 12, 'each chapter must have a distinct interaction');
});

test('expected headlines are present', () => {
  const expected = [
    'WE BEGAN.',
    'WE LOVED.',
    'WE FOUGHT.',
    'WE BELIEVED.',
    'WE GREW.',
    'WE FELL. WE STOOD.',
    'WE HOPED.',
    'WE RECEIVED GRACE.',
    'WE OVERCAME.',
    'WE LEARNED.',
    'WE GAVE THANKS.',
    'WE MADE IT!',
  ];
  CHAPTERS.forEach((c, i) => assert.equal(c.headline, expected[i]));
});

// --- progression engine -----------------------------------------------------
test('initial state is the intro, not started', () => {
  assert.equal(INITIAL_STATE.phase, 'intro');
  assert.equal(INITIAL_STATE.started, false);
  assert.equal(INITIAL_STATE.currentChapter, 1);
  assert.deepEqual(INITIAL_STATE.completed, []);
  assert.equal(INITIAL_STATE.audioEnabled, false);
});

test('START_JOURNEY unlocks January and enters the journey', () => {
  const s = run(INITIAL_STATE, { type: 'START_JOURNEY' });
  assert.equal(s.started, true);
  assert.equal(s.phase, 'journey');
  assert.equal(s.currentChapter, 1);
  assert.equal(isChapterUnlocked(s, 1), true);
  assert.equal(isChapterUnlocked(s, 2), false, 'February must be locked until January completes');
});

test('chapters cannot be completed before the journey starts', () => {
  const s = run(INITIAL_STATE, { type: 'COMPLETE_CHAPTER', chapterId: 1 });
  assert.equal(s.completed.length, 0);
  assert.equal(s.started, false);
});

test('only the current chapter can be completed (no skipping ahead)', () => {
  let s = run(INITIAL_STATE, { type: 'START_JOURNEY' });
  // Trying to complete chapter 3 while 1 is current is a no-op.
  s = run(s, { type: 'COMPLETE_CHAPTER', chapterId: 3 });
  assert.equal(s.completed.length, 0);
  assert.equal(s.currentChapter, 1);
  // Completing the current chapter advances one step.
  s = run(s, { type: 'COMPLETE_CHAPTER', chapterId: 1 });
  assert.deepEqual(s.completed, [1]);
  assert.equal(s.currentChapter, 2);
});

test('completing all twelve months is fully sequential', () => {
  let s = run(INITIAL_STATE, { type: 'START_JOURNEY' });
  for (let id = 1; id <= 12; id++) {
    assert.equal(s.currentChapter, id, `expected current ${id}`);
    s = run(s, { type: 'COMPLETE_CHAPTER', chapterId: id });
  }
  assert.equal(s.completed.length, 12);
  assert.equal(s.currentChapter, 12);
  assert.equal(getProgress(s), 1);
});

test('December completion unlocks the finale', () => {
  let s = run(INITIAL_STATE, { type: 'START_JOURNEY' });
  for (let id = 1; id <= 12; id++) s = run(s, { type: 'COMPLETE_CHAPTER', chapterId: id });
  assert.equal(shouldAutoEnterFinale(s), true);
  const f = run(s, { type: 'ENTER_FINALE' });
  assert.equal(f.phase, 'finale');
  // Finale → celebration → completion are gated and ordered.
  assert.equal(run(INITIAL_STATE, { type: 'ENTER_CELEBRATION' }).phase, 'intro');
  const c = run(f, { type: 'ENTER_CELEBRATION' });
  assert.equal(c.phase, 'celebration');
  const done = run(c, { type: 'ENTER_COMPLETION' });
  assert.equal(done.phase, 'completion');
});

test('completed chapters can be revisited, future chapters cannot', () => {
  let s = run(INITIAL_STATE, { type: 'START_JOURNEY' });
  s = run(s, { type: 'COMPLETE_CHAPTER', chapterId: 1 });
  s = run(s, { type: 'COMPLETE_CHAPTER', chapterId: 2 });
  // Revisit a completed chapter (1).
  const revisit = run(s, { type: 'GOTO_CHAPTER', chapterId: 1 });
  assert.equal(revisit.phase, 'journey');
  assert.equal(revisit.currentChapter, 1);
  // Cannot jump to a future, incomplete chapter (5). After completing 1 and 2
  // the current chapter is 3, so a locked jump leaves it unchanged.
  const locked = run(s, { type: 'GOTO_CHAPTER', chapterId: 5 });
  assert.equal(locked.currentChapter, 3, 'jumping to a locked chapter is a no-op');
});

test('replay restarts the journey from January', () => {
  let s = run(INITIAL_STATE, { type: 'START_JOURNEY' });
  s = run(s, { type: 'COMPLETE_CHAPTER', chapterId: 1 });
  s = run(s, { type: 'COMPLETE_CHAPTER', chapterId: 2 });
  const replayed = run(s, { type: 'RESTART_JOURNEY' });
  assert.equal(replayed.phase, 'journey');
  assert.equal(replayed.currentChapter, 1);
  assert.deepEqual(replayed.completed, []);
  assert.equal(replayed.started, true);
});

test('RESET returns to the intro', () => {
  let s = run(INITIAL_STATE, { type: 'START_JOURNEY' });
  s = run(s, { type: 'COMPLETE_CHAPTER', chapterId: 1 });
  const reset = run(s, { type: 'RESET' });
  assert.equal(reset.phase, 'intro');
  assert.equal(reset.started, false);
  assert.deepEqual(reset.completed, []);
});

test('audio is opt-in and reduced-motion is tracked', () => {
  let s = run(INITIAL_STATE, { type: 'SET_AUDIO', enabled: true });
  assert.equal(s.audioEnabled, true);
  s = run(s, { type: 'SET_REDUCED_MOTION', reduced: true });
  assert.equal(s.reducedMotion, true);
});

test('isChapterComplete reflects completed set', () => {
  let s = run(INITIAL_STATE, { type: 'START_JOURNEY' });
  assert.equal(isChapterComplete(s, 1), false);
  s = run(s, { type: 'COMPLETE_CHAPTER', chapterId: 1 });
  assert.equal(isChapterComplete(s, 1), true);
  assert.equal(isChapterComplete(s, 2), false);
});

// --- fixed production copy --------------------------------------------------
test('shared prayer uses the exact approved wording (collective "us")', () => {
  assert.equal(
    SHARED_PRAYER.heading,
    'A NEW YEAR. A NEW CHAPTER. A NEW BEGINNING.',
  );
  assert.equal(
    SHARED_PRAYER.body,
    'May 2027 bring divine renewal, good health, uncommon favour and answered prayers. May God bless us and our family beyond measure, in Jesus\u2019 name. Amen.',
  );
  assert.match(SHARED_PRAYER.body, /bless us and our family/);
  assert.doesNotMatch(SHARED_PRAYER.body, /bless you and your family/);
});

test('family dedication heading and signoff are exact', () => {
  assert.equal(FAMILY_DEDICATION.heading, 'TO MY WONDERFUL AUNTIES AND THEIR FAMILIES...');
  assert.equal(FAMILY_DEDICATION.signoff, 'With love, gratitude and prayers. \u2764\ufe0f');
  assert.ok(FAMILY_DEDICATION.paragraphs.length >= 8);
  assert.match(FAMILY_DEDICATION.paragraphs[0] ?? '', /Thank you for being there/);
});

test('share URL is the real production route', () => {
  assert.equal(EXPERIENCE_SHARE_URL, 'https://kerifem-digital-ventures.vercel.app/new-year-2027');
});

// --- report ----------------------------------------------------------------
let failed = 0;
for (const r of results) {
  if (r.ok) {
    console.log(`  ✓ ${r.name}`);
  } else {
    failed++;
    console.error(`  ✗ ${r.name}`);
    console.error(`      ${r.detail ?? ''}`);
  }
}
console.log(`\n${results.length - failed}/${results.length} new-year progression tests passed.`);
if (failed > 0) {
  process.exit(1);
}
