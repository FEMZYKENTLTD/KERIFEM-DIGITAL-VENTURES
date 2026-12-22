'use client';

import { useEffect, useLayoutEffect, useState } from 'react';

const PALETTES = ['luminous', 'obsidian', 'champagne', 'stage'] as const;
type Palette = (typeof PALETTES)[number];

const LABELS: Record<Palette, string> = {
  luminous: 'Luminous',
  obsidian: 'Obsidian',
  champagne: 'Champagne',
  stage: 'Daylight',
};

const THEME_COLORS: Record<Palette, string> = {
  luminous: '#05081a',
  obsidian: '#0b1321',
  champagne: '#191207',
  stage: '#f6f8fc',
};

// Match the selected palette before the browser paints hydrated UI, while
// retaining a server-safe effect for the pre-rendered default state.
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export default function ThemeToggle() {
  const [palette, setPalette] = useState<Palette>('luminous');

  useIsomorphicLayoutEffect(() => {
    const current = document.documentElement.dataset.palette;
    if (PALETTES.includes(current as Palette)) setPalette(current as Palette);
  }, []);

  useEffect(() => {
    const syncPalette = (event: Event) => {
      const next = (event as CustomEvent<Palette>).detail;
      if (PALETTES.includes(next)) setPalette(next);
    };
    window.addEventListener('kerifem-palette-change', syncPalette);
    return () => window.removeEventListener('kerifem-palette-change', syncPalette);
  }, []);

  useEffect(() => {
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', THEME_COLORS[palette]);
  }, [palette]);

  function cycle() {
    const next = PALETTES[(PALETTES.indexOf(palette) + 1) % PALETTES.length];
    document.documentElement.dataset.palette = next;
    setPalette(next);
    window.dispatchEvent(new CustomEvent('kerifem-palette-change', { detail: next }));
    try {
      localStorage.setItem('kerifem-palette-v3', next);
    } catch {
      // The palette remains available when storage is blocked.
    }
  }

  return (
    <button
      type="button"
      className="kv-palette"
      aria-label={`Switch colour palette. Current theme: ${LABELS[palette]}.`}
      title={`Theme: ${LABELS[palette]} — click to switch`}
      onClick={cycle}
    >
      <span className="kv-palette-swatch" aria-hidden="true" />
      <span>{LABELS[palette]}</span>
    </button>
  );
}
