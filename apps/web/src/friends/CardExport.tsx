import { useEffect, useState, type RefObject } from 'react';
import { Check, Copy, Download, Share2 } from 'lucide-react';
import { toFile } from './poster.ts';

type Image = { file: File; url: string };
type Message = { kind: 'error' | 'done'; text: string };

function canShare(file: File) {
  try {
    return typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] });
  } catch {
    return false;
  }
}

// The parent keys this component by the visible figures. Card switches retire
// the previous URL and a late encoder callback cannot change the new download.
export function CardExport({
  canvas,
  filename,
}: {
  canvas: RefObject<HTMLCanvasElement | null>;
  filename: string;
}) {
  const [image, setImage] = useState<Image>();
  const [message, setMessage] = useState<Message>();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const frame = canvas.current;
    if (!frame) return;
    const controller = new AbortController();
    let url: string | undefined;
    async function prepare(target: HTMLCanvasElement) {
      if (!document.fonts.check('900 32px Figtree')) {
        await Promise.race([
          document.fonts.load('900 32px Figtree').catch(() => undefined),
          new Promise((resolve) => setTimeout(resolve, 400)),
        ]);
      }
      if (controller.signal.aborted) return;
      const file = await toFile(target, filename, controller.signal);
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(file);
      setImage({ file, url });
    }
    void prepare(frame).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [canvas, filename, attempt]);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(undefined), 4000);
    return () => clearTimeout(timer);
  }, [message]);

  async function share(file: File, copy: boolean) {
    setMessage(undefined);
    try {
      if (copy) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': file })]);
        setMessage({ kind: 'done', text: 'Image copied. Paste it into your app.' });
      } else {
        await navigator.share({ files: [file], title: 'My Gloss recap' });
      }
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return;
      setMessage({
        kind: 'error',
        text: copy
          ? 'Couldn’t copy this image. Save the PNG instead.'
          : 'Couldn’t open sharing. Save the PNG to share it yourself.',
      });
    }
  }
  if (failed)
    return (
      <div role="alert">
        Couldn’t prepare the PNG.{' '}
        <button
          className="link-btn"
          onClick={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </button>
      </div>
    );
  return (
    <>
      <div className="export-actions">
        {image ? (
          <a
            className="btn"
            href={image.url}
            download={image.file.name}
            onClick={() =>
              setMessage({
                kind: 'done',
                text: 'Download requested. Check your browser’s downloads.',
              })
            }
          >
            <Download aria-hidden />
            Save PNG
          </a>
        ) : (
          <button className="btn" type="button" disabled>
            <Download aria-hidden />
            Preparing PNG…
          </button>
        )}
        {image &&
          typeof ClipboardItem !== 'undefined' &&
          typeof navigator.clipboard?.write === 'function' && (
            <button className="btn" onClick={() => void share(image.file, true)}>
              <Copy aria-hidden />
              Copy image
            </button>
          )}
        {image && canShare(image.file) && (
          <button className="btn" onClick={() => void share(image.file, false)}>
            <Share2 aria-hidden />
            Share
          </button>
        )}
      </div>
      {message && (
        <small className="export-result" role={message.kind === 'done' ? 'status' : 'alert'}>
          {message.kind === 'done' && <Check aria-hidden size={15} />}
          {message.text}
        </small>
      )}
    </>
  );
}
