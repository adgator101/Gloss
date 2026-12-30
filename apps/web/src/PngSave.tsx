import { useEffect, useRef, useState, type ReactNode } from 'react';

type SaveWindow = Window & {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<FileSystemFileHandle>;
};
type Status = 'choosing' | 'writing' | 'saved' | 'requested' | 'failed';

export function PngSave({
  image,
  children,
}: {
  image: { file: File; url: string };
  children: ReactNode;
}) {
  const [status, setStatus] = useState<Status>();
  const choosing = useRef<symbol | null>(null);
  useEffect(
    () => () => {
      choosing.current = null;
    },
    [],
  );
  const picker = (window as SaveWindow).showSaveFilePicker;
  const { file, url } = image;
  useEffect(() => {
    if (status !== 'saved' && status !== 'requested') return;
    const timeout = setTimeout(() => setStatus(undefined), 5000);
    return () => clearTimeout(timeout);
  }, [status]);

  async function save() {
    if (!picker) return;
    const request = Symbol();
    choosing.current = request;
    setStatus('choosing');
    try {
      // Open within the click's user activation, before any asynchronous work.
      const handle = await picker.call(window, {
        suggestedName: file.name,
        types: [{ description: 'PNG image', accept: { 'image/png': ['.png'] } }],
      });
      if (choosing.current !== request) return;
      setStatus('writing');
      await file.stream().pipeTo(await handle.createWritable());
      setStatus('saved');
    } catch (error) {
      if (choosing.current !== request) return;
      setStatus(
        error instanceof DOMException && error.name === 'AbortError' ? undefined : 'failed',
      );
    }
  }

  const download = (label: ReactNode, className: string) => (
    <a
      href={url}
      download={file.name}
      className={className}
      onClick={() => {
        choosing.current = null;
        setStatus('requested');
      }}
    >
      {label}
    </a>
  );
  return (
    <>
      {picker ? (
        <button
          type="button"
          className="btn"
          onClick={save}
          disabled={status === 'choosing' || status === 'writing'}
        >
          {children}
        </button>
      ) : (
        download(children, 'btn')
      )}
      {status && (
        <small className="save-status" role={status === 'failed' ? 'alert' : 'status'}>
          {status === 'choosing' && (
            <>Opening Save As… {download('Use browser download', 'link-btn')}</>
          )}
          {status === 'writing' && 'Saving image…'}
          {status === 'saved' && 'PNG saved.'}
          {status === 'requested' && (
            <>
              Download requested.{' '}
              <a href={url} target="_blank" rel="noopener noreferrer" className="link-btn">
                Open image
              </a>
            </>
          )}
          {status === 'failed' && <>Couldn’t save here. {download('Download PNG', 'link-btn')}</>}
        </small>
      )}
    </>
  );
}
