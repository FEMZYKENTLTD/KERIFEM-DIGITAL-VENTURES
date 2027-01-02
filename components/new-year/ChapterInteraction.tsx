'use client';

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, RotateCcw } from 'lucide-react';
import type { Chapter, ChapterInteractionKind } from '@/lib/new-year/chapters';
import { useReducedMotion } from '@/lib/new-year/animations';

interface ChapterInteractionProps {
  chapter: Chapter;
  onComplete: () => void;
}

interface InteractionConfig {
  actionLabel: string;
  /** How many primary-action presses fully satisfy the interaction. */
  maxSteps: number;
}

const CONFIG: Record<ChapterInteractionKind, InteractionConfig> = {
  candle: { actionLabel: 'Light the first candle', maxSteps: 1 },
  heart: { actionLabel: 'Open your heart', maxSteps: 1 },
  storm: { actionLabel: 'Push through the storm', maxSteps: 3 },
  window: { actionLabel: 'Illuminate the window', maxSteps: 1 },
  seed: { actionLabel: 'Tend the seed', maxSteps: 3 },
  rise: { actionLabel: 'Rise again', maxSteps: 1 },
  horizon: { actionLabel: 'Follow the light', maxSteps: 1 },
  grace: { actionLabel: 'Receive the blessing', maxSteps: 1 },
  gateway: { actionLabel: 'Unlock the gateway', maxSteps: 1 },
  page: { actionLabel: 'Turn the page', maxSteps: 1 },
  candles: { actionLabel: 'Light a candle of gratitude', maxSteps: 5 },
  door: { actionLabel: 'Open the final door', maxSteps: 1 },
};

/**
 * The unique primary interaction for a chapter.
 *
 * Each chapter's interaction is a small, meaningful, touch-friendly scene.
 * Performing the primary action animates the environment and advances an
 * internal step counter; when the interaction is fully satisfied the scene
 * settles into its completed state. A clear, always-available CONTINUE control
 * is the accessible alternative so the story is never blocked by the flourish.
 */
export default function ChapterInteraction({ chapter, onComplete }: ChapterInteractionProps) {
  const reduced = useReducedMotion();
  const config = CONFIG[chapter.interaction];
  const [step, setStep] = useState(0);

  const interact = () => setStep((s) => Math.min(s + 1, config.maxSteps));
  const reset = () => setStep(0);
  const complete = step >= config.maxSteps;

  return (
    <div className={`ny-interaction ny-interaction-${chapter.interaction}`}>
      <div
        className="ny-scene"
        style={
          {
            '--ny-glow': chapter.visual.glow,
            '--ny-spark': chapter.visual.spark,
          } as React.CSSProperties
        }
      >
        <SceneFor chapter={chapter} step={step} complete={complete} reduced={reduced} />
      </div>

      <div className="ny-interaction-controls">
        <div className="ny-interaction-status" aria-live="polite">
          {complete ? (
            <span>
              {chapter.interaction === 'candles' ? 'All candles lit' : 'The moment is complete'}
            </span>
          ) : (
            <span>
              {config.actionLabel} · {step}/{config.maxSteps}
            </span>
          )}
        </div>
        <div className="ny-interaction-buttons">
          <button type="button" className="ny-action" onClick={interact} disabled={complete}>
            <RotateCcw size={15} aria-hidden />
            {complete ? 'Interaction complete' : config.actionLabel}
          </button>
          {step > 0 && !complete && (
            <button type="button" className="ny-action-ghost" onClick={reset}>
              Reset
            </button>
          )}
          <button type="button" className="ny-continue" onClick={onComplete}>
            Continue
            <ArrowRight size={17} aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}

type SceneProps = {
  chapter: Chapter;
  step: number;
  complete: boolean;
  reduced: boolean;
};

function SceneFor({ chapter, step, complete, reduced }: SceneProps) {
  switch (chapter.interaction) {
    case 'candle':
      return (
        <div className="ny-scene-candle">
          <div className="ny-candle" data-lit={step >= 1 || complete}>
            <span className="ny-candle-flame" />
            <span className="ny-candle-body" />
          </div>
          <p className="ny-scene-caption">The first light of the year.</p>
        </div>
      );
    case 'heart':
      return (
        <div className="ny-scene-heart">
          <motion.div
            className="ny-heart"
            data-open={step >= 1 || complete}
            aria-hidden="true"
            initial={reduced ? {} : { opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          >
            <svg viewBox="0 0 100 100" className="ny-heart-svg" aria-hidden>
              <path
                d="M50 86 C 14 60, 10 30, 28 20 C 40 13, 50 24, 50 32 C 50 24, 60 13, 72 20 C 90 30, 86 60, 50 86 Z"
                className="ny-heart-path"
              />
            </svg>
          </motion.div>
          <p className="ny-scene-caption">A warm light, kept for the people we love.</p>
        </div>
      );
    case 'storm':
      return (
        <div className="ny-scene-storm">
          <div
            className={`ny-clouds ${complete ? 'is-cleared' : ''}`}
            data-cleared={step}
            aria-hidden
          >
            {[0, 1, 2].map((i) => (
              <span key={i} className="ny-cloud" style={{ '--i': i } as React.CSSProperties} />
            ))}
          </div>
          <motion.div
            className="ny-storm-light"
            data-visible={step >= 1 || complete}
            {...(reduced
              ? {}
              : { initial: { opacity: 0 }, animate: { opacity: step >= 1 ? 0.9 : 0.15 } })}
          />
          <p className="ny-scene-caption">Light emerging through the dark.</p>
        </div>
      );
    case 'window':
      return (
        <div className="ny-scene-window">
          <div className="ny-window-frame">
            <div className={`ny-window-light ${complete ? 'is-lit' : ''}`} data-lit={step >= 1} />
            <span className="ny-window-cross-v" />
            <span className="ny-window-cross-h" />
          </div>
          <p className="ny-scene-caption">A window of light, opened by faith.</p>
        </div>
      );
    case 'seed':
      return (
        <div className="ny-scene-seed">
          <div className={`ny-plant ${complete ? 'is-grown' : ''}`} data-grown={step}>
            <span className="ny-stem" />
            <span className="ny-leaf ny-leaf-1" />
            <span className="ny-leaf ny-leaf-2" />
            <span className="ny-leaf ny-leaf-3" />
            <span className="ny-seed" />
          </div>
          <p className="ny-scene-caption">A seed becoming something greater.</p>
        </div>
      );
    case 'rise':
      return (
        <div className="ny-scene-rise">
          <motion.div
            className="ny-rise-figure"
            data-risen={step >= 1 || complete}
            {...(reduced ? {} : { initial: { y: 40 }, animate: { y: step >= 1 ? 0 : 40 } })}
          />
          <div className={`ny-rise-horizon ${complete ? 'is-lit' : ''}`} />
          <p className="ny-scene-caption">The courage to stand, one more time.</p>
        </div>
      );
    case 'horizon':
      return (
        <div className="ny-scene-horizon">
          <div className="ny-horizon-sun" />
          <motion.span
            className="ny-horizon-trail"
            {...(reduced
              ? {}
              : { initial: { left: '10%' }, animate: { left: step >= 1 ? '82%' : '10%' } })}
          />
          <div className="ny-horizon-line" />
          <p className="ny-scene-caption">Following the light toward a new day.</p>
        </div>
      );
    case 'grace':
      return (
        <div className="ny-scene-grace">
          <div
            className={`ny-grace-rays ${complete ? 'is-revealed' : ''}`}
            data-revealed={step}
            aria-hidden
          >
            {Array.from({ length: 7 }).map((_, i) => (
              <span key={i} className="ny-ray" style={{ '--i': i } as React.CSSProperties} />
            ))}
          </div>
          <div className="ny-grace-core" data-visible={step >= 1 || complete} />
          <p className="ny-scene-caption">A blessing that arrived on its own.</p>
        </div>
      );
    case 'gateway':
      return (
        <div className="ny-scene-gateway">
          <div className="ny-gateway-frame">
            <AnimatePresence>
              {step < 1 && (
                <motion.div
                  key="bars"
                  className="ny-gateway-bars"
                  initial={{ opacity: 1 }}
                  exit={{ opacity: 0, y: -20 }}
                  transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                >
                  <span />
                  <span />
                  <span />
                  <span />
                </motion.div>
              )}
            </AnimatePresence>
            <div className={`ny-gateway-open ${complete ? 'is-open' : ''}`} data-open={step >= 1}>
              <div className="ny-gateway-light" />
            </div>
          </div>
          <p className="ny-scene-caption">A golden gateway, now open.</p>
        </div>
      );
    case 'page':
      return (
        <div className="ny-scene-page">
          <div className="ny-book">
            <span className="ny-book-page ny-book-page-left" data-turned={step >= 1} />
            <AnimatePresence mode="wait">
              {step < 1 ? (
                <motion.span
                  key="r1"
                  className="ny-book-text"
                  initial={{ opacity: 0.4 }}
                  exit={{ opacity: 0, rotate: -8 }}
                  transition={{ duration: 0.5 }}
                >
                  ?
                </motion.span>
              ) : (
                <motion.span
                  key="r2"
                  className="ny-book-text"
                  initial={{ opacity: 0, rotate: 8 }}
                  animate={{ opacity: 0.9, rotate: 0 }}
                  transition={{ duration: 0.5 }}
                >
                  ✦
                </motion.span>
              )}
            </AnimatePresence>
            <span className="ny-book-page ny-book-page-right" />
          </div>
          <p className="ny-scene-caption">Wisdom, turned one page at a time.</p>
        </div>
      );
    case 'candles':
      return (
        <div className="ny-scene-candles">
          <div className="ny-candle-row">
            {Array.from({ length: 5 }).map((_, i) => (
              <span key={i} className="ny-candle" data-lit={step > i || complete}>
                <span className="ny-candle-flame" />
                <span className="ny-candle-body" />
              </span>
            ))}
          </div>
          <p className="ny-scene-caption">Every candle, a reason to be grateful.</p>
        </div>
      );
    case 'door':
      return (
        <div className="ny-scene-door">
          <div className="ny-door-frame">
            <motion.div
              className="ny-door"
              data-open={step >= 1 || complete}
              {...(reduced
                ? {}
                : { initial: { rotateY: 0 }, animate: { rotateY: step >= 1 ? -78 : 0 } })}
            >
              <span className="ny-door-handle" />
            </motion.div>
            <div className="ny-door-light" data-visible={step >= 1 || complete} />
          </div>
          <p className="ny-scene-caption">The final door, opening into the new year.</p>
        </div>
      );
    default:
      return null;
  }
}
