import { useState } from 'react';
import { ChevronLeft, ChevronRight, Check, RotateCcw, X } from 'lucide-react';
import {
  MAX_PRACTICE_SESSIONS,
  drillSkill,
  getWordSRS,
  sourceLink,
  memoryCurve,
  practiceKey,
  recallChance,
  studyDay,
  wordStage,
  type SavedWord,
  type RevisitRow,
  type WordPracticeDay,
  type WordReview,
} from '@gloss/core';
import { Modal } from './Dialogs.tsx';
import { Sentence } from './Focus.tsx';
import { clothFor } from './books.ts';
import { Speak } from './Speak.tsx';
import type { useWordProgress } from './useWordProgress.ts';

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
    <section className="card recent-practice" aria-label="Recent practice">
      <div className="recent-date">
        <span>
          Practiced{' '}
          <time dateTime={last.day}>
            {last.day === studyDay(now) ? 'today' : dateLabel(last, now)}
          </time>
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
        See how it’s going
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
  const { skills, day, correct, attempts, xp } = entry;
  return (
    <li>
      <div className="day-line">
        <time dateTime={day}>{dateLabel(entry, now)}</time>
        <span>
          {correct} of {attempts} correct, +{xp} XP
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

const stageNames = {
  new: 'New on the shelf',
  learning: 'Still learning',
  growing: 'Growing',
  strong: 'Strong',
  mastered: 'Mastered',
};

const day = (time: number, year = false) =>
  new Date(time).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(year ? { year: 'numeric' } : {}),
  });

// Falls between reviews, jumps back at each one. The dashed part is ahead.
function Curve({
  item,
  reviews: all,
  now,
}: {
  item: SavedWord;
  reviews: WordReview[];
  now: number;
}) {
  // The recent past is what shows whether it’s holding.
  const reviews = all.filter((r) => !r.retry).slice(-12);
  const points = memoryCurve(item, reviews, now);
  if (points.length < 2) return null;
  const [w, h] = [560, 120];
  const first = points[0].at;
  const span = Math.max(1, points.at(-1)!.at - first);
  const x = (at: number) => 8 + ((at - first) * (w - 16)) / span;
  const y = (chance: number) => 10 + ((h - 20) * (1 - Math.max(0.4, chance))) / 0.6;
  const path = (part: typeof points) =>
    part
      .map((p, i) => (i ? 'L' : 'M') + x(p.at).toFixed(1) + ' ' + y(p.chance).toFixed(1))
      .join('');
  const past = points.filter((p) => p.at <= now);
  const ahead = points.filter((p) => p.at >= (past.at(-1)?.at ?? first));
  return (
    <figure className="curve">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={'Estimated memory of ' + item.word + ' since ' + day(first)}
      >
        <path d={`M0 ${y(0.9)}H${w}`} stroke="var(--line)" strokeWidth="1.5" />
        <path d={path(past)} fill="none" stroke="var(--cloth)" strokeWidth="3" />
        <path
          d={path(ahead)}
          fill="none"
          stroke="var(--cloth)"
          strokeWidth="2.5"
          strokeDasharray="3 6"
        />
        {reviews.map((r, i) => (
          <circle
            key={i}
            cx={x(r.at)}
            cy={y(1)}
            r="5"
            fill={r.correct ? 'var(--cloth)' : 'white'}
            stroke="var(--cloth)"
            strokeWidth="2.5"
          >
            <title>{day(r.at) + (r.correct ? ', remembered' : ', missed')}</title>
          </circle>
        ))}
      </svg>
      <figcaption>
        <span>{day(first)}</span>
        <span>How well it’s holding, by estimate</span>
        <span>{day(points.at(-1)!.at)}</span>
      </figcaption>
    </figure>
  );
}

export function WordHistory({
  item,
  activity,
  now,
  onClose,
  onPick,
  onRevisit,
  onEdit,
  addSentence,
}: {
  item?: SavedWord;
  activity: Activity;
  now: number;
  onClose: () => void;
  onPick: (item: SavedWord) => void;
  onEdit: (item: SavedWord) => void;
  onRevisit: (rows: RevisitRow[]) => void;
  addSentence: (item: SavedWord) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!item || !activity.sessions)
    return (
      <Modal title="Word" onClose={onClose}>
        <p role="status">
          {!item
            ? 'This word is no longer in your wordbook.'
            : activity.error || 'Opening practice history…'}
        </p>
      </Modal>
    );

  const key = practiceKey(item.word);
  const days = activity.history.get(key) ?? [];
  const reviews = activity.reviews.get(key) ?? [];
  const row = activity.revisit.find((entry) => entry.item.word === item.word);
  const practiceLabels = {
    meaning: 'Practice meaning',
    recall: 'Practice recall',
    usage: 'Use in context',
  };
  const sentence = item.contextSentence || item.example;
  const { status, dueAt } = getWordSRS(item, now);
  const early = status !== 'new' && dueAt > now;
  const xp = reviews.reduce((total, review) => total + review.xp, 0);
  const chance = recallChance(item.srs, now);
  const typed = reviews.filter((r) => r.ms && (r.kind === 'typing' || r.kind === 'context'));
  const longest = Math.max(0, ...reviews.filter((r) => r.correct).map((r) => r.days ?? 0));
  const source = sourceLink(item);
  const facts = [
    chance !== undefined && ['Likely to recall', Math.round(chance * 100) + '%'],
    reviews.length > 0 && [
      'Practiced',
      reviews.length + (reviews.length === 1 ? ' time' : ' times'),
    ],
    longest > 0 && ['Longest gap', longest + (longest === 1 ? ' day' : ' days')],
    typed.length > 0 && [
      'Fastest',
      (Math.min(...typed.map((r) => r.ms!)) / 1000).toFixed(1) + ' s',
    ],
    xp > 0 && ['Earned', xp + ' XP'],
  ].filter((fact) => !!fact);

  return (
    <Modal title={item.word} onClose={onClose} className="word-page" cloth={clothFor(item)}>
      <div className="word-history">
        <p className="word-kind">
          <span>{[item.partOfSpeech, item.phonetic].filter(Boolean).join('  ') || 'Word'}</span>
          <Speak text={item.word} label="Hear pronunciation" />
          <b>{stageNames[wordStage(item)]}</b>
        </p>
        <p className="word-meaning">{item.definition}</p>
        {sentence && <Sentence word={item.word} text={sentence} />}
        <p className="word-found">
          Saved {day(item.savedAt, true)}
          {source && (
            <>
              {' '}
              from{' '}
              <a href={source.href} target="_blank" rel="noopener noreferrer">
                {item.sourceTitle || new URL(source.href).hostname}
                {source.time && ' at ' + source.time}
              </a>
            </>
          )}
        </p>
        {item.notes && <p className="word-notes">{item.notes}</p>}
        {facts.length > 0 && (
          <dl className="word-facts">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
        <Curve item={item} reviews={reviews} now={now} />
        {days.length ? (
          <>
            <h3>
              {days.length} {days.length === 1 ? 'practice day' : 'practice days'}
            </h3>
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
              Latest result per skill each day, from up to {MAX_PRACTICE_SESSIONS} recent sessions.
            </small>
          </>
        ) : (
          !reviews.length && (
            <p className="no-history">
              No practice yet. Try it once and its memory curve starts here.
            </p>
          )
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
          <button className="btn" onClick={() => onEdit(item)}>
            Edit word
          </button>
          {row?.drills.length ? (
            <button className="btn primary" onClick={() => onRevisit([row])}>
              {row.drills.length === 1
                ? practiceLabels[drillSkill(row.drills[0])]
                : 'Practice missed skills'}
            </button>
          ) : row?.needsSentence ? (
            <button className="btn primary" onClick={() => addSentence(item)}>
              Add a sentence
            </button>
          ) : (
            <button className="btn primary" onClick={() => onPick(item)}>
              {early ? 'Practice early' : 'Practice word'}
            </button>
          )}
        </footer>
      </div>
    </Modal>
  );
}
