let currentAudio = null;
let pendingFinish = null;

function isSafeHttpUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function stopCurrentAudio(reason) {
  if (pendingFinish) {
    const finish = pendingFinish;
    pendingFinish = null;
    finish({ success: false, error: reason });
  }
  if (currentAudio) {
    currentAudio.onended = null;
    currentAudio.onerror = null;
    currentAudio.pause();
    currentAudio.src = '';
    currentAudio = null;
  }
}

chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request?.action !== 'play_audio_offscreen') {
    return false;
  }

  if (typeof request.url !== 'string' || !isSafeHttpUrl(request.url)) {
    sendResponse({ success: false, error: 'Invalid audio URL.' });
    return false;
  }

  stopCurrentAudio('interrupted');

  let settled = false;
  const timeoutId = setTimeout(() => {
    finish({ success: true });
  }, 15000);

  const finish = (result) => {
    if (settled) return;
    settled = true;
    clearTimeout(timeoutId);
    if (pendingFinish === finish) {
      pendingFinish = null;
    }
    if (currentAudio) {
      currentAudio.onended = null;
      currentAudio.onerror = null;
    }
    sendResponse(result);
  };

  pendingFinish = finish;

  const audio = new Audio(request.url);
  currentAudio = audio;

  audio.onended = () => {
    finish({ success: true });
  };

  audio.onerror = () => {
    finish({ success: false, error: 'Could not play pronunciation audio.' });
  };

  audio.play().catch((err) => {
    const message = err instanceof Error ? err.message : 'Playback failed.';
    finish({ success: false, error: message });
  });

  // Keep message channel open until audio finishes or fails.
  return true;
});
