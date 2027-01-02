'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { RotateCcw, Share2, ArrowLeft, Check } from 'lucide-react';
import { fadeUp, instantVariants, useReducedMotion } from '@/lib/new-year/animations';
import { EXPERIENCE_SHARE_URL, FINAL_MESSAGE } from '@/lib/new-year/chapters';

interface ExperienceFooterProps {
  onReplay: () => void;
}

const KERIFEM_HOME = 'https://kerifem-digital-ventures.vercel.app/';

/**
 * Final interactive stage: replay the journey, share the experience, return to
 * the main KERIFEM website, the closing message and the production credit.
 *
 * Sharing uses the native Web Share API where available and falls back to the
 * Clipboard API, always sharing the real production URL.
 */
export default function ExperienceFooter({ onReplay }: ExperienceFooterProps) {
  const reduced = useReducedMotion();
  const v = reduced ? instantVariants : fadeUp;
  const [shared, setShared] = useState<'idle' | 'done' | 'error'>('idle');

  const share = async () => {
    const payload = {
      title: 'THE YEAR WE MADE IT. | Happy New Year 2027',
      text: 'A cinematic interactive journey through twelve months of faith, resilience, love and gratitude.',
      url: EXPERIENCE_SHARE_URL,
    };
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share(payload);
        setShared('done');
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(EXPERIENCE_SHARE_URL);
        setShared('done');
        return;
      }
      setShared('error');
    } catch {
      setShared('error');
    }
  };

  return (
    <motion.footer
      className="ny-footer"
      variants={v}
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true }}
    >
      <p className="ny-footer-message">{FINAL_MESSAGE}</p>

      <div className="ny-footer-actions">
        <button type="button" className="ny-footer-button" onClick={onReplay}>
          <RotateCcw size={16} aria-hidden />
          Replay the journey
        </button>
        <button type="button" className="ny-footer-button" onClick={share}>
          <Share2 size={16} aria-hidden />
          Share the experience
        </button>
        <a className="ny-footer-button" href={KERIFEM_HOME}>
          <ArrowLeft size={16} aria-hidden />
          Return to KERIFEM
        </a>
      </div>

      <p className="ny-footer-share-status" role="status" aria-live="polite">
        {shared === 'done' && (
          <>
            <Check size={14} aria-hidden /> Share link ready: {EXPERIENCE_SHARE_URL}
          </>
        )}
        {shared === 'error' &&
          'Could not share automatically — copy the URL from your address bar.'}
      </p>

      <div className="ny-footer-credit">
        <p className="ny-eyebrow">A KERIFEM DIGITAL VENTURES PRODUCTION</p>
        <p>© 2027 KERIFEM DIGITAL VENTURES. All rights reserved.</p>
      </div>
    </motion.footer>
  );
}
