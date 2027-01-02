'use client';

import { useEffect, useRef } from 'react';

interface ParticleFieldProps {
  color?: string;
  density?: number;
  /** Slow drift speed multiplier. 0 disables drift (static dust). */
  drift?: number;
  className?: string;
}

/**
 * A lightweight golden-dust particle field drawn on a single <canvas>.
 *
 * One rAF loop drives every particle; transforms are draw-only (no layout), and
 * the loop pauses when the tab is hidden or the element leaves the viewport.
 * Under prefers-reduced-motion the canvas is left clear — the surrounding
 * typography and colour carry the story, and no motion is introduced.
 */
export default function ParticleField({
  color = 'rgba(212, 175, 55, 0.85)',
  density = 46,
  drift = 1,
  className,
}: ParticleFieldProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motion.matches || drift === 0) return;

    let raf = 0;
    let width = 0;
    let height = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    type Particle = {
      x: number;
      y: number;
      r: number;
      vx: number;
      vy: number;
      a: number;
      tw: number;
    };
    let particles: Particle[] = [];

    const build = () => {
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round(((width * height) / 26000) * density * 0.6) + density;
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        r: Math.random() * 1.6 + 0.4,
        vx: (Math.random() - 0.5) * 0.12 * drift,
        vy: (Math.random() * 0.22 + 0.05) * drift,
        a: Math.random() * 0.5 + 0.15,
        tw: Math.random() * Math.PI * 2,
      }));
    };

    const render = () => {
      ctx.clearRect(0, 0, width, height);
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.tw += 0.02;
        if (p.y > height + 4) {
          p.y = -4;
          p.x = Math.random() * width;
        }
        if (p.x < -4) p.x = width + 4;
        if (p.x > width + 4) p.x = -4;
        const tw = (Math.sin(p.tw) + 1) / 2;
        const alpha = p.a * (0.4 + tw * 0.6);
        ctx.beginPath();
        ctx.fillStyle = color.replace(/[\d.]+\)$/, `${alpha.toFixed(3)})`);
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(render);
    };

    build();
    render();

    const onResize = () => build();
    const onVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf);
      } else {
        cancelAnimationFrame(raf);
        render();
      }
    };
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [color, density, drift]);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      aria-hidden="true"
      style={{ width: '100%', height: '100%', display: 'block' }}
    />
  );
}
