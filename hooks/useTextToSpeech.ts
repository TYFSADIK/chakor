'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { speechText, speechChunks } from '@/lib/speech-text';

export interface TextToSpeechState {
  speak: (text: string, msgId?: string) => void;
  stop: () => void;
  speaking: boolean;
  speakingId: string | null;
  supported: boolean;
  voices: SpeechSynthesisVoice[];
  selectedVoice: SpeechSynthesisVoice | null;
  setSelectedVoice: (v: SpeechSynthesisVoice | null) => void;
  rate: number;
  setRate: (r: number) => void;
}

export function useTextToSpeech(): TextToSpeechState {
  const [supported, setSupported] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoice, setSelectedVoiceState] = useState<SpeechSynthesisVoice | null>(null);
  const [rate, setRateState] = useState(1.0);
  // Held in a ref: Chrome drops events for utterances that get garbage collected.
  const queueRef = useRef<SpeechSynthesisUtterance[]>([]);
  const runRef = useRef(0);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    setSupported(true);

    const savedRate = parseFloat(localStorage.getItem('chakor-tts-rate') ?? '1.0');
    if (!isNaN(savedRate)) setRateState(savedRate);

    const loadVoices = () => {
      const v = window.speechSynthesis.getVoices();
      setVoices(v);
      const savedVoiceName = localStorage.getItem('chakor-tts-voice');
      if (savedVoiceName) {
        const found = v.find((x) => x.name === savedVoiceName);
        if (found) setSelectedVoiceState(found);
      }
    };

    loadVoices();
    window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
  }, []);

  const stop = useCallback(() => {
    if (typeof window === 'undefined') return;
    runRef.current++;
    window.speechSynthesis.cancel();
    setSpeaking(false);
    setSpeakingId(null);
  }, []);

  const speak = useCallback(
    (text: string, msgId?: string) => {
      if (typeof window === 'undefined' || !window.speechSynthesis) return;
      window.speechSynthesis.cancel();

      const chunks = speechChunks(speechText(text));
      if (chunks.length === 0) return;

      // Cancelling fires events on the old utterances; the run number lets
      // those late events be ignored instead of clearing the new state.
      const run = ++runRef.current;
      const finish = () => { if (runRef.current === run) { setSpeaking(false); setSpeakingId(null); } };
      setSpeaking(true);
      setSpeakingId(msgId ?? null);
      queueRef.current = chunks.map((chunk, i) => {
        const u = new SpeechSynthesisUtterance(chunk);
        if (selectedVoice) u.voice = selectedVoice;
        u.rate = rate;
        if (i === chunks.length - 1) u.onend = finish;
        u.onerror = finish;
        return u;
      });
      queueRef.current.forEach((u) => window.speechSynthesis.speak(u));
    },
    [selectedVoice, rate],
  );

  const setSelectedVoice = useCallback((v: SpeechSynthesisVoice | null) => {
    setSelectedVoiceState(v);
    localStorage.setItem('chakor-tts-voice', v?.name ?? '');
  }, []);

  const setRate = useCallback((r: number) => {
    setRateState(r);
    localStorage.setItem('chakor-tts-rate', String(r));
  }, []);

  useEffect(() => {
    return () => { window.speechSynthesis?.cancel(); };
  }, []);

  return { speak, stop, speaking, speakingId, supported, voices, selectedVoice, setSelectedVoice, rate, setRate };
}
