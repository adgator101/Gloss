import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, History } from 'lucide-react';
import {
  activePracticeStats,
  drillSkill,
  practiceKey,
  revisitTargets,
  attemptXp,
  type PracticeSession,
  type RevisitRow,
  type SavedWord,
} from '@gloss/core';
import { WordResult } from './FocusSet.tsx';

const skills = {
  meaning: 'Match the meaning',
  word: 'Find the word',
  typing: 'Type from memory',
  context: 'Fill in the blank',
  builder: 'Rebuild the sentence',
  card: 'Flip the card',
  form: 'Choose the word form',
  phrase: 'Complete the phrase',
};

export function RevisitList({
  compact = false,
  rows,
  onRevisit,
  onHistory,
  busy,
}: {
  compact?: boolean;
  rows: RevisitRow[];
  onRevisit: (rows: RevisitRow[]) => void;
  onHistory?: (item: SavedWord) => void;
  busy?: boolean;
}) {
  const count = revisitTargets(rows).length;
  const [expanded, setExpanded] = useState(false);
  const limit = compact ? 5 : 6;
  const ordered = rows.toSorted((a, b) => Number(!a.drills.length) - Number(!b.drills.length));
  return (
    <div className="revisit-list">
      <ul>
        {(expanded ? ordered : ordered.slice(0, limit)).map((row) => (
          <li key={row.item.word}>
            <div>
              {onHistory ? (
                <button
                  className="revisit-word"
                  aria-label={'History for ' + row.item.word}
                  disabled={busy}
                  onClick={() => onHistory(row.item)}
                >
                  {row.item.word} <History />
                </button>
              ) : (
                <strong>{row.item.word}</strong>
              )}
              <p>
                {row.misses} of {row.attempts} missed on the first try
              </p>
            </div>
            <div className="revisit-skills">
              {compact && row.drills.length > 1 ? (
                <details>
                  <summary>
                    {skills[row.drills[0]]} <span>+{row.drills.length - 1}</span>
                  </summary>
                  {row.drills.slice(1).map((kind) => (
                    <p key={kind}>{skills[kind]}</p>
                  ))}
                </details>
              ) : (
                row.drills.map((kind) => <p key={kind}>{skills[kind]}</p>)
              )}
              {row.waiting && <p>Later recall: try tomorrow</p>}
              {row.needsSentence && <p>Add a sentence in Wordbook</p>}
            </div>
          </li>
        ))}
      </ul>
      {ordered.length > limit && (
        <button
          className="link-btn"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Show fewer words' : 'See all ' + ordered.length + ' words'}
        </button>
      )}
      {count > 0 && (
        <div className="revisit-start">
          <button className="btn primary" disabled={busy} onClick={() => onRevisit(rows)}>
            Practice missed words <ArrowRight />
          </button>
          <span>
            {count} {count === 1 ? 'exercise' : 'exercises'}, retries if needed
          </span>
        </div>
      )}
    </div>
  );
}

export function RevisitRecap({
  session,
  words,
  revisit,
  onClose,
  onRevisit,
}: {
  session: PracticeSession;
  words: SavedWord[];
  revisit: RevisitRow[];
  onClose: () => void;
  onRevisit: (rows: RevisitRow[]) => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);
  const rows = activePracticeStats([session], words);
  const first = session.attempts.filter((a) => !a.retry);
  const passed = first.filter((a) => a.correct).length;
  const xp = session.attempts.reduce((sum, a) => sum + attemptXp(a), 0);
  const waiting = revisit.some(
    (row) => row.waiting && rows.some((r) => r.item.word === row.item.word),
  );
  const more = revisit.flatMap((row) => {
    const drills = row.drills.filter(
      (kind) =>
        !first.some((a) => a.word === row.item.word && drillSkill(a.kind) === drillSkill(kind)),
    );
    return drills.length ? [{ ...row, drills }] : [];
  });
  return (
    <section className="set-recap revisit-recap" aria-label="Practice results">
      <div>
        <div className="word-origin">
          <Check /> Practice complete
        </div>
        <h2 ref={title} tabIndex={-1}>
          {passed} of {first.length} on the first try.
        </h2>
        <p className="set-score">
          <strong>
            {rows.length} {rows.length === 1 ? 'word' : 'words'} practiced
          </strong>{' '}
          <b>+{xp} XP</b>
        </p>
        {waiting && <p className="set-review">Come back tomorrow to check later recall.</p>}
      </div>
      <ol>
        {rows.map(({ item }) => (
          <li key={item.word}>
            <h3>{item.word}</h3>
            <p>{item.definition}</p>
            <WordResult
              attempts={session.attempts.filter(
                (a) => practiceKey(a.word) === practiceKey(item.word),
              )}
            />
          </li>
        ))}
      </ol>
      <div className="focus-actions">
        {more.length > 0 && (
          <button className="btn primary" onClick={() => onRevisit(more)}>
            Continue practicing <ArrowRight />
          </button>
        )}
        <button className={more.length ? 'btn' : 'btn primary'} onClick={onClose}>
          Done
        </button>
      </div>
    </section>
  );
}
