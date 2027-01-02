'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Sparkles } from 'lucide-react';
import Fireworks from './Fireworks';
import ParticleField from './ParticleField';
import AudioController from './AudioController';
import { fadeIn, fadeUp, instantVariants, useReducedMotion } from '@/lib/new-year/animations';

interface FinalCelebrationProps {
  audioEnabled: boolean;
  onToggleAudio: (enabled: boolean) => void;
  onEnterCelebration: () => void;
  onEnterCompletion: () => void;
}

/**
 * Stages Three and Four: the December culmination and the Happy New Year 2027
 * celebration.
 *
 * Finale: the December environment fades to near-black, a small golden light
 * appears, particles stir, and the text emerges — "AND JUST LIKE THAT...",
 * then "WE MADE IT.", then the closing line. The message breathes, then the
 * visitor proceeds into the celebration.
 *
 * Celebration: a midnight spectacle of elegant golden fireworks, atmospheric
 * particles and premium typography revealing HAPPY NEW YEAR 2027.
 */
export default function FinalCelebration({
  audioEnabled,
  onToggleAudio,
  onEnterCelebration,
  onEnterCompletion,
}: FinalCelebrationProps) {
  const reduced = useReducedMotion();
  const [phase, setPhase] = useState<'finale' | 'celebration'>('finale');
  const [finaleStep, setFinaleStep] = useState(0);

  // Drive the finale's staggered text reveal. Under reduced motion everything
  // is shown immediately so the story is never gated by timing.
  useEffect(() => {
    if (reduced) {
      setFinaleStep(3);
      return;
    }
    const timers: number[] = [];
    const steps = [1200, 2600, 4200, 5600];
    steps.forEach((delay, i) => {
      timers.push(window.setTimeout(() => setFinaleStep((s) => Math.max(s, i + 1)), delay));
    });
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [reduced]);

  const v = reduced ? instantVariants : fadeUp;

  if (phase === 'finale') {
    return (
      <section className="ny-finale" aria-label="December finale">
        <div className="ny-finale-field" aria-hidden="true">
          <ParticleField color="rgba(212, 175, 55, 0.7)" density={40} drift={1} />
          <motion.div
            className="ny-finale-light"
            initial={reduced ? {} : { scale: 0, opacity: 0 }}
            animate={{ scale: finaleStep >= 1 ? 1 : 0.2, opacity: finaleStep >= 1 ? 0.9 : 0 }}
            transition={{ duration: 1.4, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>

        <div className="ny-finale-content">
          <motion.p
            variants={v}
            initial="hidden"
            animate={{ opacity: finaleStep >= 1 ? 1 : 0 }}
            className="ny-eyebrow"
          >
            AND JUST LIKE THAT...
          </motion.p>

          <motion.h2
            variants={v}
            initial="hidden"
            animate={{ opacity: finaleStep >= 2 ? 1 : 0, y: finaleStep >= 2 ? 0 : 20 }}
            className="ny-finale-title"
          >
            WE MADE IT.
          </motion.h2>

          <motion.p
            variants={v}
            initial="hidden"
            animate={{ opacity: finaleStep >= 3 ? 1 : 0 }}
            className="ny-finale-sub"
          >
            ANOTHER YEAR. ANOTHER CHANCE. ANOTHER REASON TO BE GRATEFUL.
          </motion.p>

          {finaleStep >= 4 && (
            <motion.button
              type="button"
              variants={fadeIn}
              initial="hidden"
              animate="visible"
              className="ny-begin"
              onClick={() => {
                setPhase('celebration');
                onEnterCelebration();
              }}
            >
              <Sparkles size={17} aria-hidden />
              Enter the celebration
              <ArrowRight size={18} aria-hidden />
            </motion.button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="ny-celebration" aria-label="Happy New Year 2027 celebration">
      <div className="ny-celebration-field" aria-hidden="true">
        <div className="ny-celebration-sky" />
        <ParticleField color="rgba(255, 211, 107, 0.85)" density={64} drift={1} />
        <Fireworks color="#ffd36b" />
        <div className="ny-celebration-glow" />
      </div>

      <motion.div
        className="ny-celebration-content"
        initial={reduced ? {} : { opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
      >
        <p className="ny-eyebrow">HAPPY NEW YEAR</p>
        <h2 className="ny-celebration-title">
          HAPPY NEW YEAR
          <span className="ny-celebration-year">2027</span>
        </h2>
        <p className="ny-celebration-sub">
          Twelve months, one journey, and a beautiful reason to begin again.
        </p>

        <div className="ny-celebration-audio">
          <AudioController enabled={audioEnabled} onToggle={onToggleAudio} />
        </div>

        <button type="button" className="ny-begin" onClick={onEnterCompletion}>
          Continue
          <ArrowRight size={18} aria-hidden />
        </button>
      </motion.div>
    </section>
  );
}
