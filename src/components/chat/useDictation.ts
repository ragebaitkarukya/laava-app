/**
 * Voice dictation into the composer. The microphone is recorded only between
 * an explicit start and stop (or until the speaker has been quiet for a
 * while); the recording is then turned into text by lib/dictation.ts and
 * added to what was already in the field. What is shown is real: the level is
 * the microphone's own, and a denied or missing microphone is said plainly.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { speechToText } from '../../lib/dictation';

export type DictationState = 'off' | 'listening' | 'writing' | 'denied' | 'unsupported' | 'failed';

/** After the speaker has said something, this much quiet ends the recording. */
export const QUIET_ENDS_AFTER_MS = 2200;
/** A recording never runs longer than this. */
export const LONGEST_MS = 90_000;
/** Loudness (0..1) above which someone is speaking; a quiet room measures well under it. */
const SPEAKING = 0.045;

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
  const recording = useRef<Recording | null>(null);
  const transcription = useRef<AbortController | null>(null);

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

  /** Ends the recording; what was said is then written into the field. */
  const stop = useCallback(() => {
    const r = recording.current;
    if (r && r.recorder.state !== 'inactive') r.recorder.stop();
  }, []);

  const start = useCallback(
    async (base: string) => {
      if (recording.current || state === 'writing') return;
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return setState('unsupported');
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch (err) {
        return setState((err as DOMException).name === 'NotFoundError' ? 'unsupported' : 'denied');
      }

      const chunks: Blob[] = [];
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.onstop = async () => {
        release();
        const audio = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (audio.size < 1200) return setState('off'); // a tap on the button, nothing said
        setState('writing');
        transcription.current = new AbortController();
        try {
          const { text } = await speechToText(audio, transcription.current.signal);
          if (text) onText(`${base} ${text}`.trim());
          setState('off');
        } catch (err) {
          if (!transcription.current.signal.aborted) {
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
      let spoke = false;
      let quietSince = performance.now();
      let shown = 0;
      const listen = (now: number) => {
        analyser.getFloatTimeDomainData(samples);
        const loudness = Math.min(1, Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length) * 6);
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
      setState('listening');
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

  return { state, level, start, stop, clearError: () => setState('off') };
}
