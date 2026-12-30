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
    try {
      currentAudio.pause();
    } catch {
      // Ignore pause errors during teardown.
    }
    currentAudio.src = '';
    try {
      currentAudio.load();
    } catch {
      // Ignore load errors during teardown.
    }
    currentAudio = null;
  }
}

chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request?.action === 'stop_audio_offscreen') {
    stopCurrentAudio('stopped');
    sendResponse({ success: true });
    return false;
  }

  if (request?.action !== 'play_audio_offscreen') {
    return false;
  }

  if (typeof request.url !== 'string' || !isSafeHttpUrl(request.url)) {
    sendResponse({ success: false, error: 'Invalid audio URL.' });
    return false;
  }

  stopCurrentAudio('interrupted');

  let settled = false;
  const finish = (result) => {
    if (settled) return;
    settled = true;
    clearTimeout(timeoutId);
    if (pendingFinish === finish) {
      pendingFinish = null;
    }
    if (currentAudio === audio) {
      audio.onended = null;
      audio.onerror = null;
      if (!result.success) {
        try {
          audio.pause();
        } catch {
          // Ignore pause errors during cleanup.
        }
        audio.src = '';
      }
      currentAudio = null;
    }
    sendResponse(result);
  };

  const timeoutId = setTimeout(() => {
    finish({ success: false, error: 'Audio playback timed out' });
  }, 15000);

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
