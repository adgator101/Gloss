import { useRef, useState } from 'react';
import { ArrowDown, BookOpen } from 'lucide-react';
import { useScene } from '../hooks/useScene';
import { FloatingCard, type Wordbook } from './FloatingCard';
import { InstallActions, type Browser } from './Install';

export function Hero({ install, ...book }: Wordbook & { install: (browser: Browser) => void }) {
  const scene = useScene();
  const reopen = useRef<HTMLButtonElement>(null);
  const [closed, setClosed] = useState(false);
  const show = () => setClosed(false);
  function close() {
    setClosed(true);
    requestAnimationFrame(() => reopen.current?.focus({ preventScroll: true }));
  }
  return (
    <section className="discover" ref={scene} aria-label="Instant definitions">
      <div id="lookup" tabIndex={-1} />
      <div className="stage">
        <div className="opening">
          <h1>
            <span className="lead">Every word is an </span>
            <span className="selection">
              <a href="#lookup" onClick={show} title="Look up opportunity">
                opportunity
                <span className="drag" data-word="opportunity" aria-hidden="true" />
                <svg className="cursor" aria-hidden="true" viewBox="0 0 46 52">
                  <path
                    d="M4 4 41 29 24 31 16 47Z"
                    stroke="white"
                    fill="#101115"
                    strokeWidth="3.4"
                    strokeLinejoin="round"
                  />
                </svg>
              </a>
              <span className="period">.</span>
            </span>
          </h1>
          <div className="intro">
            <p>
              Look up words on any page or in video subtitles. Save them to your wordbook and practice with
              flashcards.
            </p>
            <InstallActions install={install} />
          </div>
        </div>
        <a className="explore" href="#lookup" onClick={show}>
          Scroll to explore <ArrowDown size={17} />
        </a>
        <div className="lookup">
          <div className="lookup-inner">
            <div className="lookup-copy">
              <h2>Right where you read.</h2>
              <p>Hear the word, explore related words, or bookmark it for later.</p>
            </div>
            <div className="lookup-card">
              {closed ? (
                <button className="btn" ref={reopen} onClick={show}>
                  <BookOpen size={19} /> Look up opportunity
                </button>
              ) : (
                <FloatingCard wordKey="opportunity" {...book} close={close} />
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
