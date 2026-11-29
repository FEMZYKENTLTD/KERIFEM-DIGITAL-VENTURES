'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/**
 * Lightweight scroll-depth parallax for the hero studio image.
 * Transform-only (translate3d), rAF-throttled, disabled for reduced motion.
 * Without JS the image renders static via server HTML fallback styles.
 */
export default function StudioImageParallax({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motion.matches) return;

    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        const y = Math.min(window.scrollY || 0, 600);
        element.style.transform = `translate3d(0, ${(y * 0.055).toFixed(2)}px, 0)`;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div ref={ref} className="studio-parallax">
      {children}
    </div>
  );
}
