'use client';

import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { createAmbientAudio, type AmbientAudio } from '@/lib/new-year/audio';

interface AudioControllerProps {
  enabled: boolean;
  onToggle: (enabled: boolean) => void;
}

/**
 * Discreet, accessible audio control for the optional atmospheric bed.
 *
 * Sound is off by default. The first press is the explicit opt-in gesture that
 * also satisfies the browser's autoplay policy; the AudioContext is only built
 * on that gesture. A mute/unmute toggle and a small volume slider are provided.
 * If Web Audio is unavailable the control still renders but is non-functional,
 * and the experience is complete without it.
 */
export default function AudioController({ enabled, onToggle }: AudioControllerProps) {
  const audioRef = useRef<AmbientAudio | null>(null);
  const [supported, setSupported] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const ok =
      typeof window.AudioContext !== 'undefined' ||
      typeof (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext !==
        'undefined';
    setSupported(ok);
    if (!ok) return;
    audioRef.current = createAmbientAudio();
    return () => {
      audioRef.current?.dispose();
      audioRef.current = null;
    };
  }, []);

  // React the enabled flag to the actual engine.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (enabled) audio.start();
    else audio.stop();
  }, [enabled]);

  const label = enabled ? 'Mute atmospheric music' : 'Enable atmospheric music';

  return (
    <div className="ny-audio" role="group" aria-label="Atmospheric audio controls">
      <button
        type="button"
        className="ny-audio-toggle"
        aria-pressed={enabled}
        aria-label={label}
        onClick={() => onToggle(!enabled)}
      >
        {enabled ? <Volume2 size={18} aria-hidden /> : <VolumeX size={18} aria-hidden />}
        <span>{enabled ? 'Sound on' : 'Sound off'}</span>
      </button>
      {enabled && supported && (
        <input
          type="range"
          className="ny-audio-volume"
          min={0}
          max={1}
          step={0.05}
          defaultValue={0.4}
          aria-label="Volume"
          onChange={(event) => audioRef.current?.setVolume(Number(event.target.value))}
        />
      )}
      {enabled && !supported && (
        <span className="ny-audio-unsupported" role="status">
          Audio unavailable
        </span>
      )}
    </div>
  );
}
