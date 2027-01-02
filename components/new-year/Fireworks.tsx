'use client';

import { useEffect, useRef } from 'react';

/**
 * Elegant golden fireworks on a single canvas.
 *
 * Bursts launch from below, expand into radiating gold particles, and fade with
 * gravity. Draw-only (no layout), rAF-throttled, pauses when hidden, and
 * disabled under prefers-reduced-motion so the celebration stays calm and
 * readable. This is procedural — no GIF or external asset.
 */
export default function Fireworks({ color = '#ffd36b' }: { color?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motion.matches) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let raf = 0;
    let width = 0;
    let height = 0;

    type P = { x: number; y: number; vx: number; vy: number; life: number; max: number; r: number };
    let particles: P[] = [];
    let shells: { x: number; y: number; targetY: number; done: boolean }[] = [];

    const build = () => {
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const burst = (x: number, y: number) => {
      const count = 60;
      const hue = Math.random() < 0.5 ? color : '#fff0cf';
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.2;
        const speed = Math.random() * 3 + 1.5;
        particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0,
          max: Math.random() * 60 + 50,
          r: Math.random() * 1.8 + 0.6,
          c: hue,
        } as P & { c: string });
      }
    };

    const launch = () => {
      const x = Math.random() * width * 0.8 + width * 0.1;
      const targetY = Math.random() * height * 0.4 + height * 0.12;
      shells.push({ x, y: height, targetY, done: false });
    };

    const render = () => {
      ctx.clearRect(0, 0, width, height);

      // Shells ascending.
      for (const shell of shells) {
        if (!shell.done) {
          shell.y -= (shell.y - shell.targetY) * 0.06 + 0.4;
          ctx.beginPath();
          ctx.fillStyle = color;
          ctx.globalAlpha = 0.8;
          ctx.arc(shell.x, shell.y, 1.6, 0, Math.PI * 2);
          ctx.fill();
          if (shell.y <= shell.targetY) {
            shell.done = true;
            burst(shell.x, shell.y);
          }
        }
      }
      shells = shells.filter((s) => !s.done);

      // Burst particles with gravity + fade.
      ctx.globalAlpha = 1;
      for (const p of particles) {
        p.life += 1;
        p.vy += 0.04; // gravity
        p.x += p.vx;
        p.y += p.vy;
        const t = 1 - p.life / p.max;
        if (t <= 0) continue;
        ctx.globalAlpha = Math.max(0, t);
        ctx.fillStyle = (p as P & { c: string }).c;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * t, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      particles = particles.filter((p) => p.life < p.max);

      raf = requestAnimationFrame(render);
    };

    build();
    render();
    let launcher = window.setInterval(launch, 900);
    const onVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf);
        window.clearInterval(launcher);
      } else {
        cancelAnimationFrame(raf);
        render();
        launcher = window.setInterval(launch, 900);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelAnimationFrame(raf);
      window.clearInterval(launcher);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [color]);

  return (
    <canvas
      ref={canvasRef}
      className="ny-fireworks"
      aria-hidden="true"
      style={{ width: '100%', height: '100%', display: 'block' }}
    />
  );
}
