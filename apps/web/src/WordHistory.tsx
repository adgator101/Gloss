import { useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, History, Check, RotateCcw, X } from 'lucide-react';
import {
  MAX_PRACTICE_SESSIONS,
  XP_PER_CORRECT,
  drillSkill,
  getWordSRS,
  practiceKey,
  studyDay,
  type SavedWord,
  type RevisitRow,
  type WordPracticeDay,
} from '@gloss/core';
import { Modal } from './Dialogs.tsx';
import { Sentence } from './Focus.tsx';
import type { useWordProgress } from './useWordProgress.ts';
import './wordHistory.css';

type Activity = ReturnType<typeof useWordProgress>;

function dateLabel(day: WordPracticeDay, now: number) {
  if (day.day === studyDay(now)) return 'Today';
  const date = new Date(day.lastSessionAt);
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric',
  });
}

function reflection(days: WordPracticeDay[]) {
  const { skills } = days.at(-1)!;
  if (skills.later === 'first' && skills.recall === 'first') {
    const previous = days.slice(0, -1).findLast((entry) => entry.skills.recall)?.skills.recall;
    if (previous === 'retry')
      return 'Last time you needed a retry. This time you remembered it on your first try.';
    if (previous === 'miss')
      return 'You missed it last time. This time you remembered it on your first try.';
    return 'You came back on another day and remembered it on your first try.';
  }
  if (skills.recall === 'retry')
    return 'You got it on a retry. Can you recall it without a second try?';
  if (skills.recall === 'miss') return 'Try typing the word again from its meaning or a sentence.';
  if (skills.usage === 'miss') return 'Practice using this word in a sentence again.';
  if (skills.meaning === 'miss') return 'Revisit the definition and match it to the word.';
  if (skills.later === 'miss')
    return 'You missed the first recall of the day and got it with more practice.';
  if (skills.usage === 'first') return 'You used it in context on your first try.';
  if (skills.recall === 'first') return 'You typed it correctly on your first try.';
  if (skills.usage === 'retry') return 'You used it in context on a retry.';
  if (skills.meaning === 'retry') return 'You found the right match on a retry.';
  return 'You matched the word and its meaning on your first try.';
}

// Keep the most recent practice day together, including partial sessions.
export function RecentPractice({
  words,
  history,
  now,
  busy,
  onHistory,
}: {
  words: SavedWord[];
  history: Activity['history'];
  now: number;
  busy: boolean;
  onHistory: (item: SavedWord) => void;
}) {
  const [selected, setSelected] = useState(0);
  const recent = words
    .flatMap((item) => {
      const days = history.get(practiceKey(item.word));
      const last = days?.at(-1);
      return days && last ? [{ item, last, days }] : [];
    })
    .sort((a, b) => b.last.lastSessionAt - a.last.lastSessionAt);
  const group = recent.filter(({ last }) => last.day === recent[0].last.day);
  if (!group.length) return null;
  const index = selected % group.length;
  const { item, last, days } = group[index];
  return (
    <section className="recent-practice" aria-label="Recent practice">
      <div className="recent-date">
        <span>
          Recent practice · <time dateTime={last.day}>{dateLabel(last, now)}</time>
        </span>
        {group.length > 1 && (
          <div>
            <button
              aria-label="Previous practiced word"
              onClick={() => setSelected((index + group.length - 1) % group.length)}
            >
              <ChevronLeft />
            </button>
            <span>
              {index + 1} / {group.length}
            </span>
            <button aria-label="Next practiced word" onClick={() => setSelected(index + 1)}>
              <ChevronRight />
            </button>
          </div>
        )}
      </div>
      <div aria-live="polite" aria-atomic="true">
        <h3>{item.word}</h3>
        <p>{reflection(days)}</p>
      </div>
      <button className="link-btn" onClick={() => onHistory(item)} disabled={busy}>
        <History /> View word history
      </button>
    </section>
  );
}

const skillNames = { meaning: 'Meaning', recall: 'Recall', usage: 'In context' } as const;
const outcomes = {
  first: { label: 'First try', Icon: Check },
  retry: { label: 'After a retry', Icon: RotateCcw },
  miss: { label: 'Missed', Icon: X },
};

function PracticeDay({ entry, now }: { entry: WordPracticeDay; now: number }) {
  const { skills, day, correct, attempts } = entry;
  return (
    <li>
      <div className="day-line">
        <time dateTime={day}>{dateLabel(entry, now)}</time>
        <span>
          {correct} of {attempts} correct · +{correct * XP_PER_CORRECT} XP
        </span>
      </div>
      <dl>
        {(['meaning', 'recall', 'usage'] as const).map((key) => {
          const result = skills[key];
          if (!result) return null;
          const { Icon, label } = outcomes[result];
          return (
            <div key={key}>
              <dt>{skillNames[key]}</dt>
              <dd data-result={result}>
                <Icon />
                {label}
              </dd>
            </div>
          );
        })}
      </dl>
      {skills.later && (
        <p>
          {skills.later === 'first'
            ? 'Remembered on a later day'
            : 'Missed the first recall of the day'}
        </p>
      )}
    </li>
  );
}

export function WordHistory({
  item,
  activity,
  now,
  onClose,
  onPick,
  onRevisit,
  addSentence,
}: {
  item?: SavedWord;
  activity: Activity;
  now: number;
  onClose: () => void;
  onPick: (item: SavedWord) => void;
  onRevisit: (rows: RevisitRow[]) => void;
  addSentence: (item: SavedWord) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!item || !activity.sessions)
    return (
      <Modal title="Word history" onClose={onClose}>
        <p role="status">
          {!item
            ? 'This word is no longer in your wordbook.'
            : activity.error || 'Opening practice history…'}
        </p>
      </Modal>
    );

  const days = activity.history.get(practiceKey(item.word)) ?? [];
  const row = activity.revisit.find((entry) => entry.item.word === item.word);
  const practiceLabels = {
    meaning: 'Practice meaning',
    recall: 'Practice recall',
    usage: 'Use in context',
  };
  const sentence = item.contextSentence || item.example;
  const { status, dueAt } = getWordSRS(item, now);
  const early = status !== 'new' && dueAt > now;
  const xp = days.reduce((total, day) => total + day.correct * XP_PER_CORRECT, 0);

  return (
    <Modal title="Word history" onClose={onClose}>
      <div className="word-history">
        <h3>{item.word}</h3>
        <p>{item.definition}</p>
        {sentence && <Sentence word={item.word} text={sentence} />}
        {days.length ? (
          <>
            <h4>
              {days.length} {days.length === 1 ? 'practice day' : 'practice days'} · {xp} XP
            </h4>
            <ol aria-label="Practice days">
              {days
                .slice(expanded ? 0 : -3)
                .reverse()
                .map((entry) => (
                  <PracticeDay key={entry.day} entry={entry} now={now} />
                ))}
            </ol>
            {days.length > 3 && (
              <button
                className="link-btn"
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? 'Show fewer days' : 'Show all ' + days.length + ' days'}
              </button>
            )}
            <small>
              Latest result per skill each day, from up to {MAX_PRACTICE_SESSIONS} recent Studio
              sessions.
            </small>
          </>
        ) : (
          <p className="no-history">
            No recorded exercises for this word yet. Practice it to see your results here.
          </p>
        )}
        <footer>
          <div>
            {status === 'new' ? (
              'Ready to learn'
            ) : !early ? (
              'Due for review'
            ) : (
              <>
                Next review{' '}
                <strong>
                  {new Date(dueAt).toLocaleString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </strong>
              </>
            )}
          </div>
          {row?.drills.length ? (
            <button className="btn primary" onClick={() => onRevisit([row])}>
              {row.drills.length === 1
                ? practiceLabels[drillSkill(row.drills[0])]
                : 'Practice missed skills'}{' '}
              <ArrowRight />
            </button>
          ) : row?.needsSentence ? (
            <button className="btn primary" onClick={() => addSentence(item)}>
              Add a sentence <ArrowRight />
            </button>
          ) : (
            <button className="btn primary" onClick={() => onPick(item)}>
              {early ? 'Practice early' : 'Practice word'} <ArrowRight />
            </button>
          )}
        </footer>
      </div>
    </Modal>
  );
}
