import { userMessage } from '@gloss/core/errors';
import { useEffect, useRef, useState } from 'react';
import {
  buildContextCloze,
  shuffle,
  type learningProgress,
  type PracticeRound,
  type PracticeSession,
  type SavedWord,
  type XpLine,
} from '@gloss/core';
import { recordMatch, type Library } from './library.ts';
import { GameFrame } from './GameFrame.tsx';
import { RoundSummary } from './RoundSummary.tsx';
import { play } from './sound.ts';

type Pick = { side: 'word' | 'meaning'; word: string };
type Pair = { word: string; missed: boolean; ms: number };
// Some definitions repeat their own word.
const masked = (word: string, text: string) =>
  (buildContextCloze(word, text) ?? text).replaceAll('_____', '…');
const clock = (ms: number) => (ms / 1000).toFixed(1);

export function Match({
  round,
  words,
  progress,
  best,
  onClose,
  onUpdate,
  again,
}: {
  round: PracticeRound;
  words: SavedWord[];
  progress: ReturnType<typeof learningProgress>;
  best?: number;
  onClose: () => void;
  onUpdate: (library: Library, sessions: PracticeSession[]) => void;
  again: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [before] = useState(words);
  const [startProgress] = useState(progress);
  const [previous] = useState(best);
  const [meanings] = useState(() => shuffle(round.questions, Math.random));
  const [picked, setPicked] = useState<Pick>();
  const [wrong, setWrong] = useState<[string, string]>();
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [missed, setMissed] = useState<Set<string>>(new Set());
  const [started, setStarted] = useState<number>();
  const [time, setTime] = useState(0);
  const [run, setRun] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ session: PracticeSession; xp: XpLine[] }>();
  const lastAt = useRef(0);
  const total = round.questions.length;
  const cleared = pairs.length === total;

  useEffect(() => {
    if (started === undefined || cleared) return;
    const timer = setInterval(() => setTime(performance.now() - started), 100);
    return () => clearInterval(timer);
  }, [started, cleared]);
  useEffect(() => {
    if (!wrong) return;
    const timer = setTimeout(() => setWrong(undefined), 420);
    return () => clearTimeout(timer);
  }, [wrong]);

  async function save(finished: Pair[], ms: number) {
    setBusy(true);
    setError('');
    try {
      const saved = await recordMatch(round, finished, ms);
      onUpdate(saved.library, saved.sessions);
      setResult(saved);
    } catch (cause) {
      setError(userMessage(cause, 'Could not save this round. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  // Event times share their origin with performance.now().
  function choose(next: Pick, at: number) {
    if (busy || cleared) return;
    // The clock starts with the first tap, after there was time to read.
    const from = started ?? at;
    if (started === undefined) {
      setStarted(at);
      lastAt.current = at;
    }
    if (!picked || picked.side === next.side) {
      play('tap');
      setPicked(picked?.word === next.word ? undefined : next);
      return;
    }
    setPicked(undefined);
    const word = next.side === 'word' ? next.word : picked.word;
    const meaning = next.side === 'meaning' ? next.word : picked.word;
    if (word !== meaning) {
      play('wrong');
      setRun(0);
      setWrong([word, meaning]);
      setMissed(new Set([...missed, word]));
      return;
    }
    play('right', run + 1);
    setRun(run + 1);
    const finished = [
      ...pairs,
      { word, missed: missed.has(word), ms: Math.round(at - lastAt.current) },
    ];
    lastAt.current = at;
    setPairs(finished);
    if (finished.length === total) {
      setTime(at - from);
      void save(finished, at - from);
    }
  }

  const done = new Map(pairs.map((p, i) => [p.word, i]));
  const tile = (side: Pick['side'], word: string, text: string) => {
    const paired = done.has(word);
    const isWrong = wrong?.[side === 'word' ? 0 : 1] === word;
    return (
      <button
        key={word}
        type="button"
        className={'match-tile ' + side}
        data-state={paired ? 'paired' : isWrong ? 'wrong' : undefined}
        aria-pressed={picked?.side === side && picked.word === word}
        disabled={paired || busy}
        onClick={(e) => choose({ side, word }, e.timeStamp)}
      >
        {text}
      </button>
    );
  };
  const xp = result?.xp.reduce((sum, line) => sum + line.xp, 0) ?? 0;
  const record = result && total === 6 && (previous === undefined || time < previous);

  return (
    <GameFrame
      dialog={dialog}
      progress={progress}
      title="Match"
      theme="match"
      marks={round.questions.map((_, i) =>
        pairs[i] ? (pairs[i].missed ? 'retry' : 'right') : 'next',
      )}
      count={pairs.length + ' of ' + total}
      xp={xp}
      run={run}
      busy={busy}
      onClose={onClose}
      status={
        <span className="match-clock" role="timer" aria-live="off">
          {clock(time)} s
        </span>
      }
    >
      {result ? (
        <RoundSummary
          title={record && previous !== undefined ? 'New best time!' : 'All matched'}
          session={result.session}
          before={before}
          words={words}
          gains={result.xp}
          progress={progress}
          start={startProgress}
          stat={{ label: 'Time', value: clock(time) + ' s' }}
          note={
            <p>
              {record
                ? previous === undefined
                  ? 'That’s the time to beat.'
                  : clock(previous - time) + ' s faster than before.'
                : previous !== undefined && total === 6
                  ? 'Your best is ' + clock(previous) + ' s.'
                  : 'Rounds of six words count for your best time.'}
            </p>
          }
        >
          <button className="btn" onClick={again}>
            Play again
          </button>
          <button className="btn primary" onClick={onClose}>
            Done
          </button>
        </RoundSummary>
      ) : (
        <div className="match-stage">
          <p className="match-hint" role="status">
            {started === undefined
              ? 'Tap a word, then its meaning. The clock starts with your first tap.'
              : wrong
                ? 'Not a pair. Try another.'
                : picked
                  ? picked.side === 'word'
                    ? 'Now find its meaning.'
                    : 'Now find its word.'
                  : cleared
                    ? 'All matched'
                    : pairs.length
                      ? total - pairs.length + ' to go'
                      : ' '}
          </p>
          <div className="match-board">
            <div role="group" aria-label="Words">
              {round.questions.map((q) => tile('word', q.word, q.word))}
            </div>
            <div role="group" aria-label="Meanings">
              {meanings.map((q) => tile('meaning', q.word, masked(q.word, q.answer)))}
            </div>
          </div>
          {error && (
            <div role="alert">
              {error}{' '}
              {cleared && (
                <button className="link-btn" onClick={() => void save(pairs, time)}>
                  Save again
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </GameFrame>
  );
}
