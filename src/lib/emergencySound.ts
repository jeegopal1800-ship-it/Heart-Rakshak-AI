let sharedAudioCtx: AudioContext | null = null;
let fallbackWavUrl: string | null = null;
let unlockedFallbackAudio: HTMLAudioElement | null = null;
let isAlertPlaying = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

/**
 * Generates an in-memory PCM WAV data URL containing a crisp 0.45s double-beep
 * so HTMLAudioElement can play even if Web Audio AudioContext is restricted.
 */
function getBeepWavUrl(): string | null {
  if (typeof window === 'undefined') return null;
  if (fallbackWavUrl) return fallbackWavUrl;

  try {
    const sampleRate = 22050;
    const durationSec = 0.75;
    const numSamples = Math.floor(sampleRate * durationSec);
    const dataSize = numSamples * 2;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    const writeStr = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);

    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      let sample = 0;

      // Two sharp medical alert tones: 0.00-0.18s (880Hz) & 0.24-0.44s (1046.5Hz)
      if (t >= 0 && t < 0.18) {
        const env = Math.min(1, t / 0.015) * Math.min(1, (0.18 - t) / 0.02);
        sample = Math.sin(2 * Math.PI * 880 * t) * 0.65 * env;
      } else if (t >= 0.24 && t < 0.44) {
        const localT = t - 0.24;
        const env = Math.min(1, localT / 0.015) * Math.min(1, (0.2 - localT) / 0.02);
        sample = Math.sin(2 * Math.PI * 1046.5 * t) * 0.7 * env;
      }

      const int16 = Math.max(-32768, Math.min(32767, Math.round(sample * 32767)));
      view.setInt16(44 + i * 2, int16, true);
    }

    const blob = new Blob([buffer], { type: 'audio/wav' });
    fallbackWavUrl = URL.createObjectURL(blob);
    return fallbackWavUrl;
  } catch {
    return null;
  }
}

/**
 * Call synchronously inside a user click/submit handler so browsers unlock
 * audio playback even if the alert triggers after an async network call.
 */
export function unlockEmergencyAudio(): void {
  try {
    const ctx = getAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      // Play a 1-sample silent buffer synchronously to unlock Safari/Chrome/Android WebView
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
    }

    // Pre-warm HTML5 Audio fallback element silently on user gesture
    const wavUrl = getBeepWavUrl();
    if (wavUrl && !unlockedFallbackAudio) {
      const audio = new Audio(wavUrl);
      audio.volume = 0.001;
      audio.muted = true;
      void audio
        .play()
        .then(() => {
          if (!isAlertPlaying) {
            audio.pause();
            audio.currentTime = 0;
            audio.muted = false;
            audio.volume = 0.9;
          }
        })
        .catch(() => {
          audio.muted = false;
          audio.volume = 0.9;
        });
      unlockedFallbackAudio = audio;
    }
  } catch {
    // Ignore audio context restrictions cleanly
  }
}

export interface BeepController {
  stop: () => void;
}

/**
 * Plays a clear, loud emergency beep pattern for ~5.5 seconds ("for a while")
 * using Web Audio API with an automatic HTMLAudioElement WAV fallback.
 */
export function startEmergencyBeepSequence(
  durationMs = 5500,
  onComplete?: () => void
): BeepController {
  let stopped = false;
  let intervalId: number | null = null;
  let stopTimeoutId: number | null = null;
  const activeOscillators = new Set<OscillatorNode>();
  isAlertPlaying = true;

  const cleanupAll = () => {
    if (stopped) return;
    stopped = true;
    isAlertPlaying = false;
    if (intervalId !== null) {
      window.clearInterval(intervalId);
      intervalId = null;
    }
    if (stopTimeoutId !== null) {
      window.clearTimeout(stopTimeoutId);
      stopTimeoutId = null;
    }
    activeOscillators.forEach((osc) => {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // Ignore already-stopped oscillator
      }
    });
    activeOscillators.clear();
    if (unlockedFallbackAudio) {
      try {
        unlockedFallbackAudio.pause();
        unlockedFallbackAudio.currentTime = 0;
        unlockedFallbackAudio.loop = false;
      } catch {
        // Ignore audio pause error
      }
    }
    onComplete?.();
  };

  const playViaHtmlAudioFallback = () => {
    if (stopped) return;
    try {
      const wavUrl = getBeepWavUrl();
      if (!wavUrl) return;
      const audio = unlockedFallbackAudio ?? new Audio(wavUrl);
      unlockedFallbackAudio = audio;
      audio.muted = false;
      audio.volume = 0.9;
      audio.loop = true;
      audio.currentTime = 0;
      void audio.play().catch(() => undefined);
    } catch {
      // Ignore HTML audio fallback failure
    }
  };

  const runSequence = async () => {
    try {
      const ctx = getAudioContext();
      if (!ctx) {
        playViaHtmlAudioFallback();
        stopTimeoutId = window.setTimeout(cleanupAll, durationMs);
        return;
      }

      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => undefined);
      }

      if (stopped) return;

      if (ctx.state !== 'running') {
        playViaHtmlAudioFallback();
        stopTimeoutId = window.setTimeout(cleanupAll, durationMs);
        return;
      }

      const triggerDoubleBeep = () => {
        if (stopped) return;
        if (ctx.state === 'suspended') {
          void ctx.resume();
        }
        const now = ctx.currentTime;
        const pulses = [
          { offset: 0, freq: 880 },
          { offset: 0.24, freq: 1046.5 },
        ];

        pulses.forEach(({ offset, freq }) => {
          try {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(freq, now + offset);

            gain.gain.setValueAtTime(0.0001, now + offset);
            gain.gain.exponentialRampToValueAtTime(0.55, now + offset + 0.015);
            gain.gain.setValueAtTime(0.55, now + offset + 0.15);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.2);

            osc.connect(gain);
            gain.connect(ctx.destination);

            activeOscillators.add(osc);
            osc.onended = () => {
              activeOscillators.delete(osc);
              try {
                osc.disconnect();
                gain.disconnect();
              } catch {
                // Ignore disconnect error
              }
            };

            osc.start(now + offset);
            osc.stop(now + offset + 0.21);
          } catch {
            // Ignore individual pulse failure
          }
        });
      };

      triggerDoubleBeep();
      intervalId = window.setInterval(triggerDoubleBeep, 800);
      stopTimeoutId = window.setTimeout(cleanupAll, durationMs);
    } catch {
      playViaHtmlAudioFallback();
      stopTimeoutId = window.setTimeout(cleanupAll, durationMs);
    }
  };

  void runSequence();

  return { stop: cleanupAll };
}

/**
 * Plays a gentle, pleasant 3-note chime (C5 -> E5 -> G5) for daily medication reminders.
 */
export function playMedicationReminderChime(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const triggerChime = () => {
      const now = ctx.currentTime;
      const notes = [
        { offset: 0, freq: 523.25 },
        { offset: 0.22, freq: 659.25 },
        { offset: 0.44, freq: 783.99 },
      ];

      notes.forEach(({ offset, freq }) => {
        try {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + offset);

          gain.gain.setValueAtTime(0.0001, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.28, now + offset + 0.025);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.36);

          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.onended = () => {
            try {
              osc.disconnect();
              gain.disconnect();
            } catch {
              // Ignore disconnect cleanup
            }
          };

          osc.start(now + offset);
          osc.stop(now + offset + 0.38);
        } catch {
          // Ignore pulse error
        }
      });
    };

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          if (ctx.state === 'running') {
            triggerChime();
          }
        })
        .catch(() => undefined);
      return;
    }

    if (ctx.state === 'running') {
      triggerChime();
    }
  } catch {
    // Ignore Web Audio restriction silently
  }
}
