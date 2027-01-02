'use client';

import { motion } from 'framer-motion';
import { fadeUp, instantVariants, useReducedMotion } from '@/lib/new-year/animations';
import { SHARED_PRAYER } from '@/lib/new-year/chapters';

/**
 * The official shared New Year prayer. The wording is approved and fixed —
 * it is a collective prayer for the creator, the aunties, their families and
 * every visitor, and must be preserved exactly (no "us" → "you", not
 * aunties-only).
 */
export default function NewYearPrayer() {
  const reduced = useReducedMotion();
  const v = reduced ? instantVariants : fadeUp;
  return (
    <motion.section
      className="ny-prayer"
      variants={v}
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true }}
      aria-label="Shared New Year prayer"
    >
      <div className="ny-prayer-mark" aria-hidden="true">
        ✝
      </div>
      <p className="ny-eyebrow">A PRAYER FOR US ALL</p>
      <h2 className="ny-prayer-heading">{SHARED_PRAYER.heading}</h2>
      <blockquote className="ny-prayer-body">
        <p>{SHARED_PRAYER.body}</p>
      </blockquote>
    </motion.section>
  );
}
