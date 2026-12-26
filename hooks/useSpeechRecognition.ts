'use client';

import { useState, useRef, useEffect, useCallback } from 'react';

export interface SpeechRecognitionState {
  listening: boolean;
  transcript: string;
  interimTranscript: string;
  supported: boolean;
  /** Why listening stopped, in words the user can act on. Null when fine. */
  error: string | null;
  start: () => void;
  stop: () => void;
  reset: () => void;
}

export function useSpeechRecognition(lang?: string): SpeechRecognitionState {
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [supported, setSupported] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recRef = useRef<any>(null);
  const finalRef = useRef('');

  useEffect(() => {
    const SR = (typeof window !== 'undefined')
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ? ((window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition)
      : null;
    setSupported(!!SR);
  }, []);

  const start = useCallback(() => {
    if (typeof window === 'undefined') return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SR = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!SR || recRef.current) return; // already listening — don't orphan a second instance

    finalRef.current = '';
    setTranscript('');
    setInterimTranscript('');
    setError(null);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rec = new SR() as any;
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = lang ?? navigator.language ?? 'en-US';

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rec.onresult = (event: any) => {
      let interim = '';
      let final = finalRef.current;
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) {
          final += result[0].transcript;
        } else {
          interim += result[0].transcript;
        }
      }
      finalRef.current = final;
      setTranscript(final);
      setInterimTranscript(interim);
    };

    rec.onend = () => {
      if (recRef.current === rec) recRef.current = null;
      setListening(false);
      setInterimTranscript('');
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rec.onerror = (event: any) => {
      const messages: Record<string, string> = {
        'not-allowed': 'Microphone is blocked. Allow it in your browser settings for this site.',
        'service-not-allowed': 'This browser has voice typing turned off.',
        'audio-capture': 'No microphone found.',
        network: 'Voice typing needs an internet connection in this browser.',
        'no-speech': "Didn't hear anything. Try again.",
      };
      if (event.error !== 'aborted') setError(messages[event.error] ?? 'Voice typing stopped. Try again.');
      if (recRef.current === rec) recRef.current = null;
      setListening(false);
      setInterimTranscript('');
    };

    try { rec.start(); } catch { setError('Could not start the microphone. Try again.'); return; }
    recRef.current = rec;
    setListening(true);
  }, [lang]);

  const stop = useCallback(() => {
    recRef.current?.stop();
    recRef.current = null;
    setListening(false);
    setInterimTranscript('');
  }, []);

  const reset = useCallback(() => {
    finalRef.current = '';
    setTranscript('');
    setInterimTranscript('');
  }, []);

  useEffect(() => {
    return () => { recRef.current?.stop(); };
  }, []);

  return { listening, transcript, interimTranscript, supported, error, start, stop, reset };
}
