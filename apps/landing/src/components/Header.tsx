import { ArrowDown, Bookmark } from 'lucide-react';

export type InfoPage = 'privacy' | 'faq' | 'credits' | 'wordbook';

export function Header({
  install,
  info,
  count,
}: {
  install: () => void;
  info: (page: InfoPage) => void;
  count: number;
}) {
  return (
    <header>
      <div className="wrap bar">
        <a className="brand" href="#top">
          <img width="38" height="38" src="/favicon.svg" alt="" />
          Gloss
        </a>
        <nav aria-label="Main">
          <button
            className="library"
            onClick={() => info('wordbook')}
            aria-label={`Wordbook, ${count} saved`}
          >
            <Bookmark size={17} fill={count ? 'currentColor' : 'none'} />
            <span>Wordbook</span>
            {count > 0 && <b>{count}</b>}
          </button>
          <a href="#subtitles">Subtitles</a>
          <a href="#flashcards">Practice</a>
        </nav>
        <button className="btn small" onClick={install}>
          Get Gloss <ArrowDown size={16} />
        </button>
      </div>
    </header>
  );
}
