import { normalizeAudioUrl } from '@gloss/core/dictionary';

const AUDIO_TIMEOUT_MS = 15_000;

type PlaybackResult = { success: true } | { success: false; error: string };
let finishPlayback: ((result: PlaybackResult) => void) | undefined;

export function stopAudioInContext(): void {
  finishPlayback?.({ success: false, error: 'interrupted' });
}

export function playAudioInContext(url: string): Promise<PlaybackResult> {
  const normalized = normalizeAudioUrl(url);
  if (!normalized) {
    return Promise.resolve({ success: false, error: 'Invalid audio URL.' });
  }

  if (typeof Audio === 'undefined') {
    return Promise.resolve({ success: false, error: 'Audio playback is unavailable.' });
  }

  stopAudioInContext();

  return new Promise((resolve) => {
    const audio = new Audio(normalized);
    const finish = (result: PlaybackResult) => {
      if (finishPlayback !== finish) return;
      finishPlayback = undefined;
      clearTimeout(timeoutId);
      audio.onended = null;
      audio.onerror = null;
      if (!result.success) {
        try {
          audio.pause();
        } catch {
          // A detached media element can fail to pause during teardown.
        }
        audio.src = '';
      }
      resolve(result);
    };

    const timeoutId = setTimeout(() => {
      finish({ success: false, error: 'Audio playback timed out' });
    }, AUDIO_TIMEOUT_MS);

    finishPlayback = finish;

    audio.onended = () => finish({ success: true });
    audio.onerror = () => finish({ success: false, error: 'Could not play pronunciation audio.' });
    audio.play().catch(() => {
      finish({
        success: false,
        error: 'Playback failed.',
      });
    });
  });
}
