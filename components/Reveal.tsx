'use client';

import { useEffect } from 'react';

/**
 * Progressive reveal-on-scroll for [data-reveal] elements.
 *
 * Mounted once in the root layout. Reveal-ready state is only enabled when JS runs,
 * so non-JS visitors see content immediately. Everything is gated behind
 * prefers-reduced-motion: reduce (elements render visible, no transitions).
 */
export default function Reveal() {
  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const targets = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));
    if (motion.matches) {
      for (const target of targets) target.classList.add('reveal-visible');
      return;
    }
    document.documentElement.classList.add('reveal-ready');
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('reveal-visible');
            observer.unobserve(entry.target);
          }
        }
      },
      { rootMargin: '0px 0px -80px 0px', threshold: 0.12 },
    );
    for (const target of targets) observer.observe(target);
    // Safety net: never leave content hidden if observer fails.
    const fallback = window.setTimeout(() => {
      for (const target of targets) target.classList.add('reveal-visible');
    }, 2500);
    return () => {
      window.clearTimeout(fallback);
      observer.disconnect();
      document.documentElement.classList.remove('reveal-ready');
    };
  }, []);
  return null;
}
