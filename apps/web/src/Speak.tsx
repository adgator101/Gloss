import { useEffect, useState } from 'react';
import { Volume2 } from 'lucide-react';

// Do not hand saved text to a network speech service.
export function Speak({ text, label }: { text: string; label: string }) {
  const [voice, setVoice] = useState<SpeechSynthesisVoice>();
  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const refresh = () =>
      setVoice(speechSynthesis.getVoices().find((v) => v.localService && /^en\b/i.test(v.lang)));
    refresh();
    speechSynthesis.addEventListener('voiceschanged', refresh);
    return () => speechSynthesis.removeEventListener('voiceschanged', refresh);
  }, []);
  if (!voice) return null;
  return (
    <button
      className="speak"
      type="button"
      aria-label={label}
      title="Listen on this device"
      onClick={() => {
        const speech = new SpeechSynthesisUtterance(text);
        speech.voice = voice;
        speech.lang = voice.lang;
        speech.rate = 0.9;
        speechSynthesis.cancel();
        speechSynthesis.speak(speech);
      }}
    >
      <Volume2 />
    </button>
  );
}
