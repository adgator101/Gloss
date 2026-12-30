import { useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Bookmark, Check, Copy, Volume2, X } from 'lucide-react';
import { providers } from '../data/content';
import { DICTIONARY } from '../data/dictionary';
import { useSpeech } from '../hooks/useSpeech';

export interface Wordbook {
  saved: string[];
  toggle: (word: string) => void;
}

export function FloatingCard({
  wordKey,
  saved,
  toggle,
  close,
}: Wordbook & {
  wordKey: string;
  close: () => void;
}) {
  const [path, setPath] = useState([wordKey]);
  const [uk, setUk] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  const { speak, speakingWord } = useSpeech();
  const id = path.at(-1)!;
  const { word, source, partOfSpeech, phoneticUS, phoneticUK, synonyms, definitions } = DICTIONARY[id];
  const related = synonyms.filter((key) => DICTIONARY[key]).slice(0, 3);
  const bookmarked = saved.includes(id);
  const saveLabel = bookmarked ? 'Remove from wordbook' : 'Save to wordbook';

  function navigate(next: string[]) {
    setCopyStatus('');
    setPath(next);
    title.current?.focus({ preventScroll: true });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(
        `${word} (${partOfSpeech}) — ${definitions.map((d) => d.meaning).join(' ')}`,
      );
      setCopyStatus('Copied');
    } catch {
      setCopyStatus('Clipboard unavailable');
    }
    window.setTimeout(() => setCopyStatus(''), 2000);
  }

  return (
    <article
      className="definition"
      aria-label="Sample lookup"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          close();
        }
      }}
    >
      <div className="word-head">
        {path.length > 1 && (
          <button className="icon" onClick={() => navigate(path.slice(0, -1))} aria-label="Back">
            <ArrowLeft />
          </button>
        )}
        <h3 ref={title} tabIndex={-1} aria-live="polite">
          {word}
        </h3>
        <button
          className="icon listen"
          aria-label={`Pronounce ${word}`}
          aria-pressed={speakingWord === word}
          onClick={() => speak(word, uk ? 'uk' : 'us')}
        >
          <Volume2 />
        </button>
        <button
          className="icon bookmark"
          aria-label={saveLabel}
          title={saveLabel}
          aria-pressed={bookmarked}
          onClick={() => toggle(id)}
        >
          <Bookmark fill={bookmarked ? 'currentColor' : 'none'} />
        </button>
        <button className="icon" aria-label="Copy definition" title="Copy definition" onClick={copy}>
          {copyStatus === 'Copied' ? <Check /> : <Copy />}
          {copyStatus && <span role="status">{copyStatus}</span>}
        </button>
        <button className="icon" onClick={close} aria-label="Close definition">
          <X />
        </button>
      </div>
      <div className="phonetic">
        <button title="Switch pronunciation accent" onClick={() => setUk(!uk)}>
          {uk ? 'UK' : 'US'}
        </button>
        {uk ? phoneticUK : phoneticUS}
      </div>
      <div className="senses">
        <span className="pos">{partOfSpeech}</span>
        <ol>
          {definitions.map(({ meaning, example }) => (
            <li key={meaning}>
              {meaning}
              {example && <blockquote>“{example}”</blockquote>}
            </li>
          ))}
        </ol>
        {!!related.length && (
          <div className="synonyms">
            {related.map((key) => (
              <button key={key} onClick={() => navigate([...path, key])}>
                {key}
              </button>
            ))}
          </div>
        )}
        <a className="source" href={providers[source].url} target="_blank" rel="noreferrer">
          {source} <ArrowUpRight size={13} />
        </a>
      </div>
    </article>
  );
}
