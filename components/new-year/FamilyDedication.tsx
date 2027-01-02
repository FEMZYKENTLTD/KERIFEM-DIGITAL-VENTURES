'use client';

import { motion } from 'framer-motion';
import { fadeUp, instantVariants, useReducedMotion } from '@/lib/new-year/animations';
import { FAMILY_DEDICATION } from '@/lib/new-year/chapters';

/**
 * The personal family dedication. The heading and every paragraph are the
 * approved production text and must be preserved exactly. It is dedicated to
 * the aunties and their families while remaining inclusive and sincere.
 */
export default function FamilyDedication() {
  const reduced = useReducedMotion();
  const v = reduced ? instantVariants : fadeUp;
  return (
    <motion.section
      className="ny-dedication"
      variants={v}
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true }}
      aria-label="Family dedication"
    >
      <p className="ny-eyebrow">A DEDICATION</p>
      <h2 className="ny-dedication-heading">{FAMILY_DEDICATION.heading}</h2>
      <div className="ny-dedication-body">
        {FAMILY_DEDICATION.paragraphs.map((paragraph, index) => (
          <p key={index}>{paragraph}</p>
        ))}
      </div>
      <p className="ny-dedication-signoff">{FAMILY_DEDICATION.signoff}</p>
    </motion.section>
  );
}
