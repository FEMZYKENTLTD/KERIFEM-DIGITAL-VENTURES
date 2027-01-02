'use client';

import { useState } from 'react';
import { ListChecks, X } from 'lucide-react';
import { CHAPTERS } from '@/lib/new-year/chapters';
import type { ExperienceState } from '@/lib/new-year/experience-state';
import { isChapterComplete, isChapterUnlocked } from '@/lib/new-year/experience-state';

interface JourneyProgressProps {
  state: ExperienceState;
  onGotoChapter: (id: number) => void;
}

/**
 * Stage: the twelve-point journey tracker.
 *
 * A connected golden constellation: the current month illuminates, completed
 * months keep their light, future months stay dim, and the connecting lines
 * light up as the visitor advances. A discreet toggle opens an overview that
 * lets the visitor revisit any completed (or current) chapter — future
 * chapters remain locked and unclickable.
 */
export default function JourneyProgress({ state, onGotoChapter }: JourneyProgressProps) {
  const [open, setOpen] = useState(false);
  const current = state.currentChapter;

  return (
    <div className="ny-progress">
      <button
        type="button"
        className="ny-progress-toggle"
        aria-expanded={open}
        aria-controls="ny-progress-overview"
        onClick={() => setOpen((v) => !v)}
      >
        <ListChecks size={15} aria-hidden />
        <span>Journey</span>
        <span className="ny-progress-count" aria-hidden>
          {state.completed.length}/{CHAPTERS.length}
        </span>
      </button>

      {open && (
        <div
          id="ny-progress-overview"
          className="ny-progress-panel"
          role="dialog"
          aria-label="Journey progress"
        >
          <div className="ny-progress-panel-head">
            <p className="ny-eyebrow">THE YEAR</p>
            <button
              type="button"
              className="ny-progress-close"
              aria-label="Close journey overview"
              onClick={() => setOpen(false)}
            >
              <X size={16} aria-hidden />
            </button>
          </div>

          <ol className="ny-constellation" aria-label="Chapter progress">
            {CHAPTERS.map((chapter, index) => {
              const done = isChapterComplete(state, chapter.id);
              const unlocked = isChapterUnlocked(state, chapter.id);
              const isCurrent = chapter.id === current;
              const cls = [
                'ny-star',
                done ? 'is-done' : '',
                isCurrent ? 'is-current' : '',
                unlocked ? 'is-unlocked' : '',
              ]
                .filter(Boolean)
                .join(' ');
              return (
                <li key={chapter.id} className="ny-star-wrap">
                  <button
                    type="button"
                    className={cls}
                    aria-label={`${chapter.name} — ${chapter.headline}${done ? ' (completed)' : ''}${isCurrent ? ' (current)' : ''}`}
                    disabled={!unlocked}
                    onClick={() => unlocked && onGotoChapter(chapter.id)}
                  >
                    <span className="ny-star-dot" />
                  </button>
                  {index < CHAPTERS.length - 1 && (
                    <span className={`ny-link ${done ? 'is-lit' : ''}`} aria-hidden />
                  )}
                </li>
              );
            })}
          </ol>

          <ol className="ny-progress-list">
            {CHAPTERS.map((chapter) => {
              const done = isChapterComplete(state, chapter.id);
              const unlocked = isChapterUnlocked(state, chapter.id);
              return (
                <li key={chapter.id} className={done ? 'is-done' : ''}>
                  <button
                    type="button"
                    disabled={!unlocked}
                    onClick={() => unlocked && onGotoChapter(chapter.id)}
                  >
                    <span className="ny-progress-num">{chapter.number}</span>
                    <span className="ny-progress-name">{chapter.name}</span>
                    <span className="ny-progress-headline">{chapter.headline}</span>
                    {done && (
                      <span className="ny-progress-check" aria-hidden>
                        ✓
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}
