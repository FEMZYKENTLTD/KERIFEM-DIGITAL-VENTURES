'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import ParticleField from './ParticleField';
import AudioController from './AudioController';
import { INTRO_NARRATION } from '@/lib/new-year/chapters';
import {
  fadeIn,
  fadeUp,
  fadeStagger,
  instantVariants,
  useReducedMotion,
} from '@/lib/new-year/animations';

interface IntroSequenceProps {
  audioEnabled: boolean;
  onToggleAudio: (enabled: boolean) => void;
  onBegin: () => void;
}

/**
 * Stage One: the cinematic introduction.
 *
 * Near-black atmosphere, drifting golden dust, layered depth and carefully
 * timed typography reveal the production card, the title, the period and the
 * supporting headline. The narration breathes in, then the visitor must
 * explicitly press BEGIN THE JOURNEY — the journey never autoplays.
 */
export default function IntroSequence({
  audioEnabled,
  onToggleAudio,
  onBegin,
}: IntroSequenceProps) {
  const reduced = useReducedMotion();
  const [begun, setBegun] = useState(false);
  const v = reduced ? instantVariants : fadeStagger;

  return (
    <section className="ny-intro" aria-label="Introduction">
      <div className="ny-intro-field" aria-hidden="true">
        <ParticleField color="rgba(212, 175, 55, 0.8)" density={52} drift={1} />
        <div className="ny-intro-glow" />
        <div className="ny-intro-veil" />
      </div>

      <motion.div
        className="ny-intro-content"
        variants={v}
        initial="hidden"
        animate="visible"
        aria-live="polite"
      >
        <motion.p variants={reduced ? instantVariants : fadeUp} className="ny-eyebrow">
          KERIFEM DIGITAL VENTURES PRESENTS
        </motion.p>

        <motion.h1 variants={reduced ? instantVariants : fadeUp} className="ny-intro-title">
          THE YEAR WE MADE IT.
        </motion.h1>

        <motion.p variants={reduced ? instantVariants : fadeUp} className="ny-intro-period">
          JANUARY — DECEMBER 2026
        </motion.p>

        <motion.p variants={reduced ? instantVariants : fadeUp} className="ny-intro-sub">
          12 Months. 1 Journey. Countless Reasons to Be Grateful.
        </motion.p>

        <motion.div variants={reduced ? instantVariants : fadeIn} className="ny-intro-rule" />

        <motion.div
          variants={reduced ? instantVariants : fadeUp}
          className="ny-intro-narration"
          data-reveal-narration
        >
          <p>{INTRO_NARRATION}</p>
        </motion.div>

        {!begun && (
          <motion.div variants={reduced ? instantVariants : fadeUp} className="ny-intro-actions">
            <button
              type="button"
              className="ny-begin"
              onClick={() => {
                setBegun(true);
                onBegin();
              }}
            >
              BEGIN THE JOURNEY
              <ArrowRight size={18} aria-hidden />
            </button>
          </motion.div>
        )}

        {begun && (
          <motion.p className="ny-intro-transitioning" role="status">
            Entering the year…
          </motion.p>
        )}

        <motion.div variants={reduced ? instantVariants : fadeIn} className="ny-intro-audio">
          <AudioController enabled={audioEnabled} onToggle={onToggleAudio} />
        </motion.div>
      </motion.div>
    </section>
  );
}
