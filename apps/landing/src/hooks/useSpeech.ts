import { useCallback, useEffect, useRef, useState } from 'react';

export type AccentChoice = 'us' | 'uk';

export function useSpeech() {
  const [speakingWord, setSpeakingWord] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const stop = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore synthesis errors
      }
    }
    setSpeakingWord(null);
  }, []);

  const speak = useCallback(
    (word: string, accent: AccentChoice = 'us') => {
      stop();
      setSpeakingWord(word);

      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          const utterance = new SpeechSynthesisUtterance(word);
          utterance.lang = accent === 'uk' ? 'en-GB' : 'en-US';
          utterance.rate = 0.94;
          const voices = window.speechSynthesis.getVoices();
          const preferred = voices.find((v) =>
            accent === 'uk'
              ? v.lang.toLowerCase().startsWith('en-gb')
              : v.lang.toLowerCase().startsWith('en-us'),
          );
          if (preferred) utterance.voice = preferred;
          utterance.onend = () => {
            setSpeakingWord((cur) => (cur === word ? null : cur));
          };
          utterance.onerror = () => {
            setSpeakingWord((cur) => (cur === word ? null : cur));
          };
          window.speechSynthesis.speak(utterance);
          // Safety fallback in case a browser swallows onend
          timerRef.current = window.setTimeout(() => {
            setSpeakingWord((cur) => (cur === word ? null : cur));
          }, 2200);
          return;
        } catch {
          // fall through to visual pulse timer
        }
      }

      timerRef.current = window.setTimeout(() => {
        setSpeakingWord((cur) => (cur === word ? null : cur));
      }, 950);
    },
    [stop],
  );

  useEffect(() => stop, [stop]);

  return { speakingWord, speak, stop };
}
