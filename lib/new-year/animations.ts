'use client';

import { useEffect, useState } from 'react';
import type { Variants } from 'framer-motion';

/**
 * Shared motion tokens for the experience. All durations are intentionally
 * restrained so transitions feel cinematic without slowing the reader. Every
 * variant is paired with a reduced-motion fallback in the components that use
 * it (the `useReducedMotion` hook), so the story stays readable for everyone.
 */

export const EASE_LUXURY = [0.22, 1, 0.36, 1] as const;

export const fadeIn: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.9, ease: EASE_LUXURY } },
};

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 24 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.8, ease: EASE_LUXURY } },
};

export const fadeStagger: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.12, delayChildren: 0.05 } },
};

/** Detect the OS-level reduced-motion preference and keep it in sync. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  return reduced;
}

/** A no-op variant set used when motion is reduced: everything is visible. */
export const instantVariants: Variants = {
  hidden: {},
  visible: {},
};
