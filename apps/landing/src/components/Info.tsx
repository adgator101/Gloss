import { useEffect, useRef, type ReactNode } from 'react';
import { ArrowUpRight, Plus, X } from 'lucide-react';
import { faq, providers, repo } from '../data/content';
import type { InfoPage } from './Header';

export function Dialog({
  children,
  close,
  label,
}: {
  children: ReactNode;
  close: () => void;
  label: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={label}
      onCancel={close}
      onClick={(event) => {
        if (event.target === ref.current) close();
      }}
    >
      {children}
    </dialog>
  );
}

export function Info({
  page,
  close,
  children,
  credits,
}: {
  page: InfoPage;
  close: () => void;
  children: ReactNode;
  credits: () => void;
}) {
  const title = {
    faq: 'Common questions',
    privacy: 'Privacy',
    credits: 'API credits',
    wordbook: 'Demo wordbook',
  }[page];
  return (
    <Dialog label={title} close={close}>
      <div className="info">
        <button className="icon close" aria-label="Close" onClick={close}>
          <X />
        </button>
        <h2>{title}</h2>
        {page === 'credits' && (
          <>
            <p>
              These services power Gloss. The demos on this site use sample definitions and your browser’s
              speech synthesis.
            </p>
            {Object.entries(providers).map(([name, { url, role }]) => (
              <a className="provider" key={name} href={url} target="_blank" rel="noreferrer">
                <span>
                  {name}
                  <small>{role}</small>
                </span>
                <ArrowUpRight />
              </a>
            ))}
            <p>
              Thanks to{' '}
              <a href="https://en.wiktionary.org/wiki/Wiktionary:Copyrights">Wiktionary contributors</a> for
              their open dictionary.
            </p>
          </>
        )}
        {page === 'wordbook' && children}
        {page === 'privacy' && (
          <>
            <div className="privacy-copy">
              <h3>Local by default</h3>
              <p>
                Gloss stores your wordbook, history, settings and study progress in your browser. There are no
                ads, trackers or Gloss servers. You can use it without an account.
              </p>
              <h3>What leaves your browser?</h3>
              <p>
                For new lookups, Gloss sends just the selected word or phrase to its{' '}
                <button onClick={credits}>dictionary providers</button>. Pronunciations use hosted audio or
                the browser’s{' '}
                <a href="https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API">Web Speech API</a>.
                Some voices run remotely.
              </p>
              <h3>Optional sync with Google Drive</h3>
              <p>
                Connect Google to sync your words, history, preferences and stats directly through the{' '}
                <a href="https://developers.google.com/workspace/drive/api/guides/appdata">
                  Google Drive API
                </a>
                . Gloss can only access its private app data folder. The beta may require your own Google
                OAuth client ID. See the{' '}
                <a href={repo + '#optional-google-oauth-setup-cloud-sync'}>setup guide</a>.
              </p>
              <small>
                Gloss’s use and transfer of information received from Google APIs adheres to the{' '}
                <a href="https://developers.google.com/terms/api-services-user-data-policy">
                  Google API Services User Data Policy
                </a>
                , including the Limited Use requirements.
              </small>
            </div>
            <a className="policy" href={repo + '/blob/HEAD/PRIVACY.md'}>
              Read the privacy policy <ArrowUpRight size={16} />
            </a>
          </>
        )}
        {page === 'faq' &&
          faq.map(([q, a]) => (
            <details key={q}>
              <summary>
                {q}
                <Plus size={20} />
              </summary>
              <p>{a}</p>
            </details>
          ))}
      </div>
    </Dialog>
  );
}
