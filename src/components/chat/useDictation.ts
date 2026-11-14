/**
 * Voice dictation into the composer. The microphone is recorded only between
 * an explicit start and stop (or until the speaker has been quiet for a
 * while); the recording is then turned into text by lib/dictation.ts and
 * added to what was already in the field. What is shown is real: the level is
 * the microphone's own, and a denied or missing microphone is said plainly.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { speechToText } from '../../lib/dictation';
import { settingsStore } from '../../lib/settings';

/**
 * `silent`: the microphone is open but gives no signal at all (unplugged, muted, or a virtual device with
 * nothing feeding it). `unheard`: it works, but nobody spoke.
 */
export type DictationState = 'off' | 'listening' | 'writing' | 'denied' | 'unsupported' | 'failed' | 'silent' | 'unheard';

/** After the speaker has said something, this much quiet ends the recording. */
export const QUIET_ENDS_AFTER_MS = 2200;
/** A recording never runs longer than this. */
export const LONGEST_MS = 60_000;
/**
 * Writing down what was said never takes longer than this; past it the user is told, instead of waiting on
 * "Writing down what you said…" (owner, 2026-11-14: a minute of it, and then nothing). Measured through the route:
 * 2 s for a sentence, 2 s for a minute of speech.
 */
export const WRITING_LIMIT_MS = 25_000;
/** Loudness (0..1) above which someone is speaking; a quiet room measures well under it. */
const SPEAKING = 0.045;
/** A microphone whose loudest sample stays under this for this long is giving nothing at all: even a quiet room has noise. */
const DEAD_BELOW = 0.0005;
const DEAD_AFTER_MS = 1500;

/**
 * Whether a microphone is dead rather than merely quiet. (Found on the owner's PC, 2026-11-12: its only
 * microphone is a virtual one that delivers exact silence while nothing is connected to it.)
 */
export const isDeadMicrophone = (loudestSample: number, listenedMs: number) => listenedMs >= DEAD_AFTER_MS && loudestSample < DEAD_BELOW;

interface Recording {
  recorder: MediaRecorder;
  stream: MediaStream;
  audio: AudioContext;
  frame: number;
  limit: number;
}

/** `onText` receives the composer text with the dictated words added to what was there. */
export function useDictation(onText: (text: string) => void) {
  const [state, setState] = useState<DictationState>('off');
  /** How loud the microphone is right now, 0..1 (only while listening). */
  const [level, setLevel] = useState(0);
  /** The microphone in use, by the name Windows gives it (for saying which one gives no sound). */
  const [microphone, setMicrophone] = useState('');
  const recording = useRef<Recording | null>(null);
  const transcription = useRef<AbortController | null>(null);
  /** The microphone is being opened (it takes a moment); a stop asked for meanwhile is kept for when it is open. */
  const starting = useRef(false);
  const stopWhenOpen = useRef(false);

  const release = useCallback(() => {
    const r = recording.current;
    recording.current = null;
    if (!r) return;
    cancelAnimationFrame(r.frame);
    window.clearTimeout(r.limit);
    r.stream.getTracks().forEach((track) => track.stop());
    void r.audio.close().catch(() => {});
    setLevel(0);
  }, []);

  /**
   * Ends the recording; what was said is then written into the field. Asked while the microphone is still being
   * opened (keys let go at once), the recording ends as soon as it begins.
   */
  const stop = useCallback(() => {
    const r = recording.current;
    if (r && r.recorder.state !== 'inactive') r.recorder.stop();
    else if (starting.current) stopWhenOpen.current = true;
  }, []);

  const start = useCallback(
    async (base: string) => {
      if (recording.current || starting.current || state === 'writing') return;
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return setState('unsupported');
      starting.current = true;
      stopWhenOpen.current = false;
      let stream: MediaStream;
      try {
        const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
        const chosen = settingsStore.get().microphoneId;
        // The microphone chosen in Settings; if it has been unplugged since, Windows' default rather than nothing.
        stream = await navigator.mediaDevices
          .getUserMedia({ audio: chosen ? { ...audio, deviceId: { exact: chosen } } : audio })
          .catch((err) => (chosen ? navigator.mediaDevices.getUserMedia({ audio }) : Promise.reject(err)));
      } catch (err) {
        starting.current = false;
        return setState((err as DOMException).name === 'NotFoundError' ? 'unsupported' : 'denied');
      }

      setMicrophone(stream.getAudioTracks()[0]?.label.replace(/^(?:Default|Communications) - /, '') ?? '');
      const chunks: Blob[] = [];
      let spoke = false;
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.onstop = async () => {
        release();
        // Nothing said is never sent to be transcribed: a transcriber given silence makes words up.
        if (!spoke) return setState('unheard');
        const audio = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        setState('writing');
        const own = (transcription.current = new AbortController());
        try {
          const { text } = await speechToText(audio, AbortSignal.any([own.signal, AbortSignal.timeout(WRITING_LIMIT_MS)]));
          // Nothing made out of the recording is said, never passed over in silence.
          if (!text) return setState('unheard');
          onText(`${base} ${text}`.trim());
          setState('off');
        } catch (err) {
          if (!own.signal.aborted) {
            console.warn('[Dictation]', err);
            setState('failed');
          }
        }
      };

      // The microphone's real level, for the button's ring, and the quiet that ends a recording by itself.
      const audio = new AudioContext();
      const analyser = audio.createAnalyser();
      analyser.fftSize = 1024;
      audio.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const began = performance.now();
      let quietSince = began;
      let shown = 0;
      let loudest = 0;
      const listen = (now: number) => {
        analyser.getFloatTimeDomainData(samples);
        const loudness = Math.min(1, Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length) * 6);
        for (const v of samples) loudest = Math.max(loudest, Math.abs(v));
        if (isDeadMicrophone(loudest, now - began)) {
          recorder.onstop = null;
          recorder.stop();
          release();
          return setState('silent');
        }
        if (loudness > SPEAKING) {
          spoke = true;
          quietSince = now;
        }
        if (now - shown > 80) {
          shown = now;
          setLevel(loudness);
        }
        if (spoke && now - quietSince > QUIET_ENDS_AFTER_MS) return stop();
        if (recording.current) recording.current.frame = requestAnimationFrame(listen);
      };
      recording.current = { recorder, stream, audio, frame: requestAnimationFrame(listen), limit: window.setTimeout(stop, LONGEST_MS) };
      recorder.start();
      starting.current = false;
      setState('listening');
      // The keys were let go while the microphone was opening: end it now (nothing was said into it).
      if (stopWhenOpen.current) {
        stopWhenOpen.current = false;
        stop();
      }
    },
    [onText, release, state, stop]
  );

  useEffect(
    () => () => {
      transcription.current?.abort();
      const r = recording.current;
      if (r) r.recorder.onstop = null;
      release();
    },
    [release]
  );

  return { state, level, microphone, start, stop, clearError: () => setState('off') };
}
