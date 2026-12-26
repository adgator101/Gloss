import type { AccentPreference } from '../types/wordType.ts';

export interface SpeakTextOptions {
  lang?: string;
  accent?: AccentPreference;
  rate?: number;
  onEnd?: () => void;
  onError?: () => void;
}

export function isTtsAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.speechSynthesis?.speak === 'function' &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export function resolveTtsLang(accent?: AccentPreference, lang?: string): string {
  const explicit = lang?.trim();
  if (explicit) return explicit;
  if (accent === 'us') return 'en-US';
  if (accent === 'uk') return 'en-GB';
  if (accent === 'au') return 'en-AU';
  return 'en';
}

function selectVoice(
  voices: SpeechSynthesisVoice[],
  targetLang: string,
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;

  const lower = targetLang.toLowerCase();
  const baseLang = lower.split('-')[0];

  const exact = voices.find((v) => v.lang.toLowerCase() === lower);
  if (exact) return exact;

  const prefix = voices.find((v) => v.lang.toLowerCase().startsWith(lower));
  if (prefix) return prefix;

  const base = voices.find((v) => v.lang.toLowerCase().startsWith(`${baseLang}-`));
  if (base) return base;

  return voices.find((v) => v.lang.toLowerCase() === baseLang) ?? null;
}

export function speakText(text: string, options?: SpeakTextOptions): boolean {
  const cleaned = text.trim();
  if (!cleaned || !isTtsAvailable()) return false;

  try {
    const synth = window.speechSynthesis;
    synth.cancel();

    const utterance = new SpeechSynthesisUtterance(cleaned);
    const targetLang = resolveTtsLang(options?.accent, options?.lang);
    utterance.lang = targetLang;

    if (typeof options?.rate === 'number' && Number.isFinite(options.rate)) {
      utterance.rate = Math.min(2, Math.max(0.5, options.rate));
    }

    const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
    const matchedVoice = selectVoice(voices, targetLang);
    if (matchedVoice) {
      utterance.voice = matchedVoice;
    }

    utterance.onend = () => {
      options?.onEnd?.();
    };
    utterance.onerror = () => {
      options?.onError?.();
    };

    synth.speak(utterance);
    return true;
  } catch {
    options?.onError?.();
    return false;
  }
}

export function stopSpeaking(): void {
  if (!isTtsAvailable()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore errors from browsers blocking cancellation during teardown.
  }
}
