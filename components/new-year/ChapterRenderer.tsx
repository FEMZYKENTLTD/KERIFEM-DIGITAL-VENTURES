'use client';

import { motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import type { Chapter } from '@/lib/new-year/chapters';
import { fadeUp, fadeStagger, instantVariants, useReducedMotion } from '@/lib/new-year/animations';
import ChapterInteraction from './ChapterInteraction';

interface ChapterRendererProps {
  chapter: Chapter;
  onComplete: () => void;
}

/**
 * Renders one monthly chapter: its number, name, emotional headline, original
 * narrative, unique atmospheric environment and its interaction. The
 * environment background is driven by the chapter's own colour palette so the
 * year visibly brightens and shifts as the visitor progresses.
 */
export default function ChapterRenderer({ chapter, onComplete }: ChapterRendererProps) {
  const reduced = useReducedMotion();
  const stagger = reduced ? instantVariants : fadeStagger;
  const up = reduced ? instantVariants : fadeUp;

  return (
    <motion.article
      className="ny-chapter"
      key={chapter.id}
      variants={stagger}
      initial="hidden"
      animate="visible"
      aria-label={`Chapter ${chapter.number}: ${chapter.name}`}
      style={
        {
          '--ny-sky-top': chapter.visual.sky[0],
          '--ny-sky-bottom': chapter.visual.sky[1],
          '--ny-glow': chapter.visual.glow,
          '--ny-spark': chapter.visual.spark,
        } as React.CSSProperties
      }
    >
      <div className="ny-chapter-env" aria-hidden="true">
        <div className="ny-chapter-sky" />
        <div className="ny-chapter-glow" />
        <div className="ny-chapter-grain" />
      </div>

      <div className="ny-chapter-inner">
        <motion.div variants={up} className="ny-chapter-head">
          <span className="ny-chapter-number">{chapter.number}</span>
          <span className="ny-chapter-name">{chapter.name}</span>
        </motion.div>

        <motion.h2 variants={up} className="ny-chapter-headline">
          {chapter.headline}
        </motion.h2>

        <motion.div variants={up} className="ny-chapter-body">
          {chapter.narrative.split('\n\n').map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
        </motion.div>

        <motion.div variants={up} className="ny-chapter-theme">
          <span>{chapter.theme}</span>
        </motion.div>

        <motion.div variants={up} className="ny-chapter-interaction">
          <ChapterInteraction chapter={chapter} onComplete={onComplete} />
        </motion.div>

        <motion.button type="button" variants={up} className="ny-chapter-next" onClick={onComplete}>
          {chapter.id === 12 ? 'Complete the year' : 'Continue the journey'}
          <ArrowRight size={17} aria-hidden />
        </motion.button>
      </div>
    </motion.article>
  );
}
