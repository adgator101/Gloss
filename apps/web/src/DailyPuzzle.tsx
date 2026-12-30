import { useId, useState } from 'react';
import type { PracticeRound } from '@gloss/core';
import type { dailyRecall } from './dailyRecall.ts';
import { Pip } from '../../../packages/mascot/src/Pip.tsx';
import { RecallField, Stars } from './Recall.tsx';

export type OpenGame = (
  round: PracticeRound,
  stars: { earned: number; goal: number },
  guess: string,
) => void;
export function DailyPuzzle({
  board,
  round,
  busy,
  play,
  intro,
}: {
  intro: boolean;
  board: ReturnType<typeof dailyRecall>;
  round?: PracticeRound;
  busy: boolean;
  play: OpenGame;
}) {
  const [guess, setGuess] = useState('');
  const [expanded, setExpanded] = useState(false);
  const clueId = useId();
  const { earned, goal } = board;
  const first = round?.questions[0];
  const longClue = !intro && first && first.prompt.length > 155;
  return (
    <section className="card puzzle" aria-label="Daily recall">
      <div className="puzzle-title">
        <h2>Daily recall</h2>
        <Stars earned={earned} goal={goal} />
      </div>
      {round && first ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy)
              play(
                { ...round, session: { ...round.session, startedAt: Date.now() } },
                { earned, goal },
                guess.trim(),
              );
          }}
        >
          <div>
            <div id={clueId}>
              {!intro && (
                <p className="puzzle-hint">
                  {first.partOfSpeech ? first.partOfSpeech + ' · ' : ''}
                  {/^[a-z]+$/i.test(first.answer)
                    ? first.answer.length + (first.answer.length === 1 ? ' letter' : ' letters')
                    : 'Word or phrase'}
                </p>
              )}
              <p className="puzzle-clue" data-folded={longClue && !expanded}>
                {intro ? 'Can you type your new word from memory?' : first.prompt}
              </p>
            </div>
            {longClue && (
              <button
                type="button"
                className="clue-toggle link-btn"
                aria-expanded={expanded}
                aria-controls={clueId}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? 'Shorten clue' : 'Show full clue'}
              </button>
            )}
          </div>
          <div className="puzzle-row">
            {!intro && (
              <RecallField
                compact
                expected={first.answer}
                label="Daily guess"
                describedBy={clueId}
                value={guess}
                update={setGuess}
                disabled={busy}
              />
            )}
            <button type="submit" className="btn" disabled={busy} data-ready={!!guess.trim()}>
              {guess.trim() ? 'Check answer' : earned ? 'Continue recall' : 'Play now'}
            </button>
          </div>
        </form>
      ) : (
        <div className="all-stars">
          <Pip mood="happy" />
          <p>
            {goal === 1 ? 'Word recalled!' : 'All ' + goal + ' recalled!'} Come back tomorrow for
            new clues.
          </p>
        </div>
      )}
    </section>
  );
}
