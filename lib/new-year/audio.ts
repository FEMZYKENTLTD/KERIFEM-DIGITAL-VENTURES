/**
 * THE YEAR WE MADE IT. — Optional atmospheric audio.
 *
 * The brief requires optional atmospheric instrumental music that is disabled by
 * default, explicitly opt-in, and must degrade gracefully when unavailable. To
 * avoid shipping any copyrighted or licensed recording, the ambient bed is
 * generated procedurally with the Web Audio API: a soft, warm pad built from
 * detuned oscillators through a low-pass filter with a slow amplitude LFO. It
 * sounds calm and cinematic without any audio asset or network request, and it
 * is original by construction.
 *
 * If Web Audio is unavailable (older browser, insecure context) every method is
 * a safe no-op and the experience remains fully complete without sound.
 */

export type AmbientAudio = {
  /** Begin producing sound. Safe to call repeatedly. */
  start: () => void;
  /** Stop producing sound. Safe to call repeatedly. */
  stop: () => void;
  /** 0..1 volume. */
  setVolume: (volume: number) => void;
  /** Release the AudioContext entirely. */
  dispose: () => void;
};

const BASE_FREQUENCY = 110; // A2 — a warm, grounded root
const DETUNE_CENTS = 6; // slight chorus width

function isWebAudioAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const hasWebkit =
    typeof (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext !==
    'undefined';
  return typeof window.AudioContext !== 'undefined' || hasWebkit;
}

/**
 * Build the ambient engine. The AudioContext is only created on first `start()`
 * because browsers require a user gesture to start audio; constructing it
 * eagerly would throw or be suspended before the visitor opts in.
 */
export function createAmbientAudio(): AmbientAudio {
  let context: AudioContext | null = null;
  let master: GainNode | null = null;
  let nodes: OscillatorNode[] = [];
  let lfo: OscillatorNode | null = null;
  let lfoGain: GainNode | null = null;
  let started = false;
  let volume = 0.4;

  const ensureContext = (): AudioContext | null => {
    if (!isWebAudioAvailable()) return null;
    if (!context) {
      const Ctor: typeof AudioContext =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      try {
        context = new Ctor();
      } catch {
        return null;
      }
      master = context.createGain();
      master.gain.value = 0; // start silent, fade in on start()
      master.connect(context.destination);
    }
    return context;
  };

  const buildVoices = (ctx: AudioContext) => {
    if (!master) return;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 720;
    filter.Q.value = 0.6;
    filter.connect(master);

    // Two detuned oscillators plus a soft fifth give the pad a warm, open feel.
    const voices: Array<[OscillatorType, number, number]> = [
      ['sine', 1, 0],
      ['triangle', 1.5, -DETUNE_CENTS],
      ['sine', 2, DETUNE_CENTS],
    ];

    for (const [type, freqMult, detune] of voices) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = BASE_FREQUENCY * freqMult;
      osc.detune.value = detune;
      const gain = ctx.createGain();
      gain.gain.value = type === 'triangle' ? 0.12 : 0.22;
      osc.connect(gain);
      gain.connect(filter);
      osc.start();
      nodes.push(osc);
    }

    // Slow amplitude LFO — a gentle, breathing swell.
    lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.07;
    lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.06;
    lfo.connect(lfoGain);
    lfoGain.connect(master.gain);
    lfo.start();
  };

  const teardown = () => {
    for (const osc of nodes) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // already stopped
      }
    }
    nodes = [];
    if (lfo) {
      try {
        lfo.stop();
        lfo.disconnect();
      } catch {
        // already stopped
      }
      lfo = null;
    }
    if (lfoGain) {
      try {
        lfoGain.disconnect();
      } catch {
        // already disconnected
      }
      lfoGain = null;
    }
    started = false;
  };

  return {
    start() {
      const ctx = ensureContext();
      if (!ctx || !master || started) return;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      buildVoices(ctx);
      started = true;
      // Fade in so the opt-in never feels like a sudden snap.
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      master.gain.linearRampToValueAtTime(volume, now + 1.6);
    },
    stop() {
      const ctx = context;
      if (!ctx || !master || !started) return;
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      master.gain.linearRampToValueAtTime(0, now + 0.5);
      const toStop = nodes;
      const toStopLfo = lfo;
      window.setTimeout(() => {
        toStop.forEach((osc) => {
          try {
            osc.stop();
            osc.disconnect();
          } catch {
            // already stopped
          }
        });
        if (toStopLfo) {
          try {
            toStopLfo.stop();
            toStopLfo.disconnect();
          } catch {
            // already stopped
          }
        }
      }, 620);
      teardown();
    },
    setVolume(next: number) {
      volume = Math.max(0, Math.min(1, next));
      if (context && master && started) {
        master.gain.setTargetAtTime(volume, context.currentTime, 0.2);
      }
    },
    dispose() {
      teardown();
      if (context) {
        try {
          context.close();
        } catch {
          // already closed
        }
      }
      context = null;
      master = null;
    },
  };
}
