import { useEffect, useEffectEvent, useState } from 'react';

type Image = { file: File; url: string };

// Key each download by its visible contents. Switching images cancels stale
// encodes and releases the old URL, even if the filename did not change.
export function usePng(filename: string, getCanvas: () => HTMLCanvasElement | null) {
  const [image, setImage] = useState<Image>();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const render = useEffectEvent(getCanvas);
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    async function prepare() {
      if (!document.fonts.check('900 32px Figtree')) {
        await Promise.race([
          document.fonts.load('900 32px Figtree').catch(() => undefined),
          new Promise((resolve) => setTimeout(resolve, 400)),
        ]);
      }
      if (controller.signal.aborted) return;
      const canvas = render();
      if (!canvas) throw new Error('Missing image');
      const file = await toFile(canvas, filename, controller.signal);
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(file);
      setImage({ file, url });
    }
    void prepare().catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [filename, attempt]);
  function retry() {
    setFailed(false);
    setAttempt((n) => n + 1);
  }
  return { image, failed, retry };
}

export function toFile(canvas: HTMLCanvasElement, filename: string, signal: AbortSignal) {
  return new Promise<File>((resolve, reject) => {
    let finished = false;
    function finish(blob: Blob | null) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      if (signal.aborted) return reject(signal.reason);
      try {
        // Some engines defer toBlob until idle. Only use a synchronous read if
        // that encoder stalls on this fixed-size canvas.
        const data =
          blob ??
          Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), (c) =>
            c.charCodeAt(0),
          );
        resolve(new File([data], filename, { type: 'image/png' }));
      } catch (error) {
        reject(error);
      }
    }
    const cancel = () => finish(null);
    const timer = setTimeout(() => finish(null), 650);
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) return cancel();
    try {
      canvas.toBlob(finish, 'image/png');
    } catch {
      finish(null);
    }
  });
}
