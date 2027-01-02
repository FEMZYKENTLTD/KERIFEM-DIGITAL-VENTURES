/**
 * THE YEAR WE MADE IT. — Sequential chapter progression engine.
 *
 * Pure, framework-agnostic state machine so the core unlocking rules are
 * unit-testable without a browser. React binds to the reducer in
 * ExperienceShell; all progression rules live here.
 *
 * Rules enforced:
 *  - The introduction is the initial state.
 *  - January unlocks only after the visitor starts the journey.
 *  - A chapter can only be completed if it is the current (next expected)
 *    chapter, so future chapters cannot be accidentally unlocked.
 *  - Completed chapters can be revisited at any time.
 *  - Completing December unlocks the finale.
 */

import { CHAPTER_COUNT, CHAPTERS } from './chapters';

export type ExperiencePhase =
  | 'intro' // cinematic introduction, pre-start
  | 'journey' // actively progressing through the twelve months
  | 'finale' // December culmination -> "WE MADE IT."
  | 'celebration' // Happy New Year 2027 reveal
  | 'completion'; // prayer, dedication, final interactions

export type ChapterId = number;

export interface ExperienceState {
  phase: ExperiencePhase;
  /** Journey has been started (BEGIN THE JOURNEY pressed). */
  started: boolean;
  /** 1..12 while in the journey; the next chapter to complete. */
  currentChapter: ChapterId;
  /** Ids of completed chapters (kept as a sorted array for serialisability). */
  completed: ChapterId[];
  /** Audio is opt-in; disabled by default. */
  audioEnabled: boolean;
  /** Respects prefers-reduced-motion. */
  reducedMotion: boolean;
}

export type ExperienceAction =
  | { type: 'START_JOURNEY' }
  | { type: 'COMPLETE_CHAPTER'; chapterId: ChapterId }
  | { type: 'GOTO_CHAPTER'; chapterId: ChapterId }
  | { type: 'ENTER_FINALE' }
  | { type: 'ENTER_CELEBRATION' }
  | { type: 'ENTER_COMPLETION' }
  | { type: 'RESTART_JOURNEY' }
  | { type: 'SET_AUDIO'; enabled: boolean }
  | { type: 'SET_REDUCED_MOTION'; reduced: boolean }
  | { type: 'RESET' };

export const INITIAL_STATE: ExperienceState = {
  phase: 'intro',
  started: false,
  currentChapter: 1,
  completed: [],
  audioEnabled: false,
  reducedMotion: false,
};

function sortedUnique(ids: ChapterId[]): ChapterId[] {
  return Array.from(new Set(ids)).sort((a, b) => a - b);
}

export function isChapterUnlocked(state: ExperienceState, chapterId: ChapterId): boolean {
  if (!state.started) return false;
  // Current chapter and anything already completed can be visited.
  return chapterId <= state.currentChapter || state.completed.includes(chapterId);
}

export function isChapterComplete(state: ExperienceState, chapterId: ChapterId): boolean {
  return state.completed.includes(chapterId);
}

/** Progress 0..1 across the twelve months, derived from completed count. */
export function getProgress(state: ExperienceState): number {
  if (state.phase === 'intro') return 0;
  return state.completed.length / CHAPTER_COUNT;
}

export function experienceReducer(
  state: ExperienceState,
  action: ExperienceAction,
): ExperienceState {
  switch (action.type) {
    case 'START_JOURNEY': {
      if (state.started) return state;
      return { ...state, started: true, phase: 'journey', currentChapter: 1 };
    }

    case 'COMPLETE_CHAPTER': {
      const { chapterId } = action;
      // Completing a chapter requires an active journey. This guards against
      // completing from the intro (where currentChapter is still 1) and keeps
      // the action meaningless outside the journey phase.
      if (!state.started || state.phase !== 'journey') return state;
      // Only the current (next expected) chapter can be completed — this is the
      // guard that prevents skipping ahead. Already-completed chapters are a
      // no-op so replaying/revisiting is harmless.
      if (chapterId !== state.currentChapter) return state;
      if (state.completed.includes(chapterId)) return state;

      const completed = sortedUnique([...state.completed, chapterId]);
      const isLast = chapterId === CHAPTER_COUNT;
      return {
        ...state,
        completed,
        currentChapter: isLast ? CHAPTER_COUNT : chapterId + 1,
      };
    }

    case 'GOTO_CHAPTER': {
      const { chapterId } = action;
      if (!isChapterUnlocked(state, chapterId)) return state;
      // Moving to a previously completed chapter re-opens it for review without
      // altering the sequential currentChapter pointer.
      return { ...state, phase: 'journey', currentChapter: chapterId };
    }

    case 'ENTER_FINALE': {
      // Only reachable once December is complete.
      if (state.phase !== 'journey' || !state.completed.includes(CHAPTER_COUNT)) return state;
      return { ...state, phase: 'finale' };
    }

    case 'ENTER_CELEBRATION': {
      if (state.phase !== 'finale') return state;
      return { ...state, phase: 'celebration' };
    }

    case 'ENTER_COMPLETION': {
      if (state.phase !== 'celebration') return state;
      return { ...state, phase: 'completion' };
    }

    case 'RESTART_JOURNEY': {
      return {
        ...state,
        started: true,
        phase: 'journey',
        currentChapter: 1,
        completed: [],
      };
    }

    case 'SET_AUDIO':
      return { ...state, audioEnabled: action.enabled };

    case 'SET_REDUCED_MOTION':
      return { ...state, reducedMotion: action.reduced };

    case 'RESET':
      return {
        ...INITIAL_STATE,
        reducedMotion: state.reducedMotion,
        audioEnabled: state.audioEnabled,
      };

    default:
      return state;
  }
}

/**
 * Derive which phase a completed-December state should show. Called by the UI
 * after a December completion to decide whether to show the finale automatically.
 */
export function shouldAutoEnterFinale(state: ExperienceState): boolean {
  return state.phase === 'journey' && state.completed.includes(CHAPTER_COUNT);
}

/** Validate that the chapter list is well-formed and sequential. */
export function validateChapters(): { ok: true } | { ok: false; error: string } {
  if (CHAPTERS.length !== CHAPTER_COUNT) {
    return { ok: false, error: 'CHAPTERS length does not match CHAPTER_COUNT' };
  }
  for (let i = 0; i < CHAPTERS.length; i++) {
    if (CHAPTERS[i].id !== i + 1) {
      return {
        ok: false,
        error: `Chapter at index ${i} has id ${CHAPTERS[i].id}, expected ${i + 1}`,
      };
    }
  }
  return { ok: true };
}
