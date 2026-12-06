/**
 * Per-service visual identity: each service funnel is a "specialist environment"
 * inside the same luminous studio. Themes drive scoped accent colors and pick
 * which animated motif renders in the hero. All motifs are pure CSS/SVG and
 * disable themselves under prefers-reduced-motion.
 */
export type ServiceTheme = {
  environment: string;
  kicker: string;
  /** primary luminous accent for this room */
  accent: string;
  /** secondary accent */
  accentSoft: string;
  /** deep glow used behind the motif panel */
  glow: string;
  /** short signal phrase shown on the motif panel */
  signal: string;
};

export const serviceThemes: Record<string, ServiceTheme> = {
  software: {
    environment: 'THE ENGINEERING FLOOR',
    kicker: 'Software Development',
    accent: '#00e5ff',
    accentSoft: '#3478ff',
    glow: 'rgba(0, 229, 255, 0.28)',
    signal: 'ARCHITECTURE · DATA · DELIVERY',
  },
  web: {
    environment: 'THE BROWSER BAY',
    kicker: 'Web Development',
    accent: '#3478ff',
    accentSoft: '#7c3aed',
    glow: 'rgba(52, 120, 255, 0.3)',
    signal: 'RESPONSIVE · FAST · DISCOVERABLE',
  },
  ai: {
    environment: 'THE INTELLIGENCE DESK',
    kicker: 'AI Integration',
    accent: '#a855f7',
    accentSoft: '#ec4899',
    glow: 'rgba(168, 85, 247, 0.32)',
    signal: 'MODELS · GUARDRAILS · REVIEW',
  },
  automation: {
    environment: 'THE ORCHESTRATION LAYER',
    kicker: 'API Engineering & Automation',
    accent: '#00e5ff',
    accentSoft: '#a855f7',
    glow: 'rgba(0, 229, 255, 0.24)',
    signal: 'TRIGGERS · FLOWS · RETRIES',
  },
  design: {
    environment: 'THE CREATIVE CANVAS',
    kicker: 'Graphics & Digital Design',
    accent: '#ec4899',
    accentSoft: '#ffb547',
    glow: 'rgba(236, 72, 153, 0.3)',
    signal: 'TYPE · COLOR · COMPOSITION',
  },
  writing: {
    environment: 'THE EDITORIAL SUITE',
    kicker: 'Writing & Documentation',
    accent: '#ffb547',
    accentSoft: '#d4af37',
    glow: 'rgba(255, 181, 71, 0.26)',
    signal: 'STRUCTURE · CLARITY · VOICE',
  },
  training: {
    environment: 'THE LEARNING LAB',
    kicker: 'Technology Training',
    accent: '#ffd98a',
    accentSoft: '#00e5ff',
    glow: 'rgba(255, 217, 138, 0.24)',
    signal: 'GOALS · PRACTICE · PROJECTS',
  },
};
