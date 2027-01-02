'use client';

import { useEffect, useReducer } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, X } from 'lucide-react';
import { CHAPTER_COUNT, getChapter } from '@/lib/new-year/chapters';
import {
  INITIAL_STATE,
  experienceReducer,
  shouldAutoEnterFinale,
  type ExperienceAction,
} from '@/lib/new-year/experience-state';
import { useReducedMotion } from '@/lib/new-year/animations';
import IntroSequence from './IntroSequence';
import ChapterRenderer from './ChapterRenderer';
import FinalCelebration from './FinalCelebration';
import JourneyProgress from './JourneyProgress';
import NewYearPrayer from './NewYearPrayer';
import FamilyDedication from './FamilyDedication';
import ExperienceFooter from './ExperienceFooter';

/**
 * THE YEAR WE MADE IT. — ExperienceShell.
 *
 * Owns the progression engine and renders the active stage: the cinematic
 * introduction, the twelve sequential chapters, the December finale and 2027
 * celebration, and the prayer / dedication / final interactions. No ordinary
 * KERIFEM navigation is rendered here; a discreet exit control returns the
 * visitor to the main site.
 */
export default function ExperienceShell() {
  const [state, dispatch] = useReducer(experienceReducer, INITIAL_STATE);
  const systemReduced = useReducedMotion();

  // Keep the engine's reduced-motion flag in sync with the OS preference.
  useEffect(() => {
    if (state.reducedMotion !== systemReduced) {
      dispatch({ type: 'SET_REDUCED_MOTION', reduced: systemReduced });
    }
  }, [systemReduced, state.reducedMotion]);

  const dispatchAction = (action: ExperienceAction) => dispatch(action);

  const handleCompleteChapter = () => {
    const current = state.currentChapter;
    dispatch({ type: 'COMPLETE_CHAPTER', chapterId: current });
    // Completing December unlocks the finale.
    if (current === CHAPTER_COUNT) {
      dispatch({ type: 'ENTER_FINALE' });
    }
  };

  // Safety net: if December is somehow completed without the finale firing,
  // ensure the experience cannot stall in the journey phase.
  useEffect(() => {
    if (shouldAutoEnterFinale(state)) {
      dispatch({ type: 'ENTER_FINALE' });
    }
  }, [state]);

  const phase = state.phase;
  const chapter = getChapter(state.currentChapter);

  // A single key drives cross-fades: the chapter number during the journey so
  // consecutive months melt into one continuous cinematic flow.
  const stageKey = phase === 'journey' ? `journey-${state.currentChapter}` : phase;

  return (
    <div className="ny-shell" data-phase={phase}>
      <div className="ny-chrome" aria-hidden="false">
        <Link href="/" className="ny-exit">
          <ArrowLeft size={16} aria-hidden />
          <span>Exit</span>
        </Link>
        {phase === 'journey' && (
          <JourneyProgress
            state={state}
            onGotoChapter={(id) => dispatchAction({ type: 'GOTO_CHAPTER', chapterId: id })}
          />
        )}
      </div>

      <div className="ny-stage-wrap">
        <AnimatePresence mode="wait">
          {phase === 'intro' && (
            <motion.div
              key="intro"
              className="ny-stage"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
            >
              <IntroSequence
                audioEnabled={state.audioEnabled}
                onToggleAudio={(enabled) => dispatchAction({ type: 'SET_AUDIO', enabled })}
                onBegin={() => dispatchAction({ type: 'START_JOURNEY' })}
              />
            </motion.div>
          )}

          {phase === 'journey' && chapter && (
            <motion.div
              key={stageKey}
              className="ny-stage"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16 }}
              transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
            >
              <ChapterRenderer chapter={chapter} onComplete={handleCompleteChapter} />
            </motion.div>
          )}

          {(phase === 'finale' || phase === 'celebration') && (
            <motion.div
              key="finale"
              className="ny-stage"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
            >
              <FinalCelebration
                audioEnabled={state.audioEnabled}
                onToggleAudio={(enabled) => dispatchAction({ type: 'SET_AUDIO', enabled })}
                onEnterCelebration={() => dispatchAction({ type: 'ENTER_CELEBRATION' })}
                onEnterCompletion={() => dispatchAction({ type: 'ENTER_COMPLETION' })}
              />
            </motion.div>
          )}

          {phase === 'completion' && (
            <motion.div
              key="completion"
              className="ny-stage ny-stage-scroll"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
            >
              <NewYearPrayer />
              <FamilyDedication />
              <ExperienceFooter onReplay={() => dispatchAction({ type: 'RESTART_JOURNEY' })} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <button
        type="button"
        className="ny-skip"
        onClick={() => dispatchAction({ type: 'RESET' })}
        aria-label="Restart the experience from the beginning"
      >
        <X size={15} aria-hidden />
      </button>
    </div>
  );
}
