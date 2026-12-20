'use client';

import { useEffect } from 'react';

/**
 * Loads the webfont stylesheet without blocking first paint.
 *
 * A plain `<link rel="stylesheet">` to fonts.googleapis.com is render-blocking:
 * the browser will not paint text until that cross-origin sheet resolves, which
 * measured 3.5 s LCP on the homepage against 1.0 s on pages that painted before
 * it returned. Injecting the same link after hydration means the page paints
 * immediately in the local fallback stack and upgrades to Playfair Display /
 * Poppins when the fonts arrive (`display=swap` keeps the text visible).
 *
 * The link is appended rather than toggled so the browser treats it as a normal
 * stylesheet once inserted. A <noscript> fallback in the layout covers
 * JavaScript-disabled clients, where paint is not the bottleneck.
 */
const FONT_HREF =
  'https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,500;0,600;0,700;1,500&family=Poppins:wght@400;500;600;700&display=swap';

export function DeferredFonts() {
  useEffect(() => {
    if (document.querySelector('link[data-deferred-fonts]')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = FONT_HREF;
    link.dataset.deferredFonts = 'true';
    document.head.appendChild(link);
  }, []);
  return null;
}
