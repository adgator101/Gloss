import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Bookmark, Check, RotateCcw, Volume2 } from 'lucide-react';
import type { Wordbook } from './FloatingCard';
import { InstallActions, type Browser } from './Install';
import { useSpeech } from '../hooks/useSpeech';
import { DICTIONARY } from '../data/dictionary';

type Stage = 'read' | 'recall' | 'use' | 'complete';

function SampleLesson({ saved, toggle, lookup }: Wordbook & { lookup: (key: string) => void }) {
  const [stage, setStage] = useState<Stage>('read');
  const [answer, setAnswer] = useState('');
  const [feedback, setFeedback] = useState('');
  const { speak, speakingWord } = useSpeech();
  const { word, partOfSpeech, phoneticUS, definitions } = DICTIONARY.lucid;
  const bookmarked = saved.includes(word);
  const demo = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current)
      demo.current?.querySelector<HTMLElement>('input,h2')?.focus({ preventScroll: true });
  }, [stage]);

  function advance(next: Stage) {
    started.current = true;
    setAnswer('');
    setFeedback('');
    setStage(next);
  }

  return (
    <div className="sample" ref={demo}>
      <div className="sample-heading">
        <span>Studio preview</span>
        <span>
          {stage === 'read'
            ? '1 / 3'
            : stage === 'recall'
              ? '2 / 3'
              : stage === 'use'
                ? '3 / 3'
                : 'Complete'}
        </span>
      </div>
      {stage === 'read' ? (
        <>
          <div className="sample-entry">
            <h2 tabIndex={-1}>{word}</h2>
            <button
              className="icon"
              aria-label="Pronounce lucid"
              aria-pressed={speakingWord === word}
              onClick={() => speak(word, 'us')}
            >
              <Volume2 />
            </button>
          </div>
          <div className="sample-meta">
            {partOfSpeech} · {phoneticUS}
          </div>
          <p>{definitions[0].meaning}</p>
          <blockquote>
            “Her{' '}
            <button onClick={() => lookup(word)} aria-label="Look up lucid">
              {word}
            </button>{' '}
            explanation made the idea click.”
          </blockquote>
          <button
            className="btn"
            onClick={() => {
              if (!bookmarked) toggle(word);
              advance('recall');
            }}
          >
            {bookmarked ? (
              'Practice again'
            ) : (
              <>
                <Bookmark size={18} /> Save and practice
              </>
            )}{' '}
            <ArrowRight size={17} />
          </button>
        </>
      ) : stage === 'recall' ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (answer.trim().toLowerCase() === word) advance('use');
            else setFeedback('Try again. It starts with “lu” and has five letters.');
          }}
        >
          <label htmlFor="missing-word">Which word means “clear and easy to understand”?</label>
          <input
            id="missing-word"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder="Type the word"
            maxLength={60}
            required
          />
          <button className="btn">
            Check word <ArrowRight size={17} />
          </button>
          <button type="button" className="text-link" onClick={() => advance('read')}>
            See the word again
          </button>
        </form>
      ) : stage === 'use' ? (
        <>
          <h2 tabIndex={-1}>You recalled “{word}”.</h2>
          <p>Now complete the sentence.</p>
          <blockquote>“She gave a lucid _____ of a difficult idea.”</blockquote>
          <div className="pick">
            {['explain', 'explanation', 'explaining'].map((option) => (
              <button
                key={option}
                onClick={() => {
                  if (option === 'explanation') advance('complete');
                  else setFeedback('“Lucid” describes a noun. Which option names a thing?');
                }}
              >
                {option}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <h2 tabIndex={-1}>
            <Check size={24} /> Lesson complete
          </h2>
          <blockquote>
            “She gave a lucid <mark>explanation</mark> of a difficult idea.”
          </blockquote>
          <p>
            You recalled the word and used it in context. Try it in a sentence of your own tomorrow.
          </p>
          <button className="text-link" onClick={() => advance('read')}>
            <RotateCcw size={16} /> Repeat lesson
          </button>
        </>
      )}
      <div className="sample-feedback" role="status">
        {feedback}
      </div>
      <small>Demo only · Resets on reload</small>
    </div>
  );
}

export function Hero({
  install,
  ...book
}: Wordbook & { install: (browser: Browser) => void; lookup: (key: string) => void }) {
  return (
    <section className="hero wrap" aria-label="Learn English with Gloss">
      <div className="intro">
        <h1>
          Turn words you find into words <em>you use.</em>
        </h1>
        <p>
          Save English words from articles and subtitles with their original sentences. Practice
          with flashcards when they’re due.
        </p>
        <InstallActions install={install} />
        <small>Free browser extension · No account required</small>
      </div>
      <div className="sample-scene" id="lookup">
        <SampleLesson {...book} />
      </div>
    </section>
  );
}
