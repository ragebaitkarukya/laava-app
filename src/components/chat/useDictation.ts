/**
 * Voice dictation into the composer through the WebView's SpeechRecognition.
 * It only starts on an explicit user action, shows its real state (never a
 * simulated level meter), and reports a denied or missing microphone instead
 * of pretending to listen.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

export type DictationState = 'off' | 'listening' | 'denied' | 'unsupported';

interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

function createRecognition(): Recognition | null {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

/** `onText` receives the composer text with the dictated words appended to `base`. */
export function useDictation(onText: (text: string) => void) {
  const [state, setState] = useState<DictationState>('off');
  const recognitionRef = useRef<Recognition | null>(null);

  const stop = useCallback(() => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setState((s) => (s === 'listening' ? 'off' : s));
  }, []);

  const start = useCallback(
    (base: string) => {
      const recognition = createRecognition();
      if (!recognition) {
        setState('unsupported');
        return;
      }
      let committed = base;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const { transcript } = e.results[i][0];
          if (e.results[i].isFinal) committed = `${committed} ${transcript}`.trim();
          else interim += transcript;
        }
        onText(`${committed} ${interim}`.trim());
      };
      recognition.onerror = (e) => {
        recognitionRef.current = null;
        setState(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'denied' : 'off');
      };
      recognition.onend = () => {
        recognitionRef.current = null;
        setState((s) => (s === 'listening' ? 'off' : s));
      };
      recognitionRef.current = recognition;
      setState('listening');
      recognition.start();
    },
    [onText]
  );

  useEffect(() => () => recognitionRef.current?.stop(), []);

  return { state, start, stop, clearError: () => setState('off') };
}
