'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

/**
 * Progressive reveal-on-scroll for [data-reveal] elements.
 *
 * Route-aware: re-scans the DOM after every client-side navigation, because
 * App Router navigations do not remount the layout (and therefore this effect
 * must capture freshly inserted elements itself). Every hidden state is
 * transient: an IntersectionObserver reveals on approach, a 2s fail-safe reveals
 * everything on the page, and a pure-CSS animation backstop reveals content even
 * if this component or the observer never runs. Without JS (or with
 * prefers-reduced-motion) content renders visible immediately.
 */
export default function Reveal() {
  const pathname = usePathname();

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const revealAll = () => {
      for (const target of document.querySelectorAll('[data-reveal]')) {
        target.classList.add('reveal-visible');
      }
    };
    if (motion.matches) {
      revealAll();
      return undefined;
    }

    document.documentElement.classList.add('reveal-ready');
    // Reveal anything already in view immediately (no flash on navigation).
    const targets = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('reveal-visible');
            observer.unobserve(entry.target);
          }
        }
      },
      { rootMargin: '0px 0px -60px 0px', threshold: 0.08 },
    );
    for (const target of targets) {
      if (target.classList.contains('reveal-visible')) continue;
      observer.observe(target);
    }
    const fallback = window.setTimeout(revealAll, 2000);
    return () => {
      window.clearTimeout(fallback);
      observer.disconnect();
    };
  }, [pathname]);

  return null;
}
