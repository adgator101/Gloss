import { useState } from 'react';
import type { useWordProgress } from './useWordProgress.ts';
import { RevisitList } from './Revisit.tsx';
import { RecentPractice } from './WordHistory.tsx';
import {
  ArrowRight,
  BookMarked,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CalendarClock,
  History,
  Layers3,
  Play,
  LockKeyhole,
  Pencil,
  Plus,
  Sparkles,
  Trophy,
} from 'lucide-react';
import {
  canBuildSentence,
  computeWordStats,
  learningProgress,
  practiceKey,
  studyDay,
  XP_PER_CORRECT,
  XP_PER_LEVEL,
  type LearningStats,
  type PracticeSession,
  type SavedWord,
  type WordSkill,
  type RevisitRow,
} from '@gloss/core';
import { goalReviewWords, samples } from './library.ts';
import { Bolt, CardsArt, Fire, KeysArt, Medal, PuzzleArt, TargetArt } from './Artwork.tsx';

type Start = (mode: PracticeSession['mode'], pool?: SavedWord[]) => void;
type Progress = ReturnType<typeof learningProgress>;
type Overview = ReturnType<typeof computeWordStats>;

interface DashboardProps {
  stats: LearningStats;
  progress: Progress;
  overview: Overview;
  words: SavedWord[];
  busy: boolean;
  start: Start;
  editGoal: () => void;
  showHistory: () => void;
}

function GoalAndStreak({
  stats,
  progress,
  editGoal,
  words,
  busy,
  start,
}: Pick<DashboardProps, 'stats' | 'progress' | 'editGoal' | 'words' | 'busy' | 'start'>) {
  const { streak, todayReviewed, week, remaining } = progress;
  const done = remaining === 0;
  const percent = Math.min(100, (todayReviewed / stats.dailyGoal) * 100);
  const active = week.some((day) => day.today && day.active);
  const extra = active ? goalReviewWords(words, remaining) : [];
  const goalHint = done
    ? 'New goal tomorrow.'
    : todayReviewed
      ? remaining + (remaining === 1 ? ' more review to go.' : ' more reviews to go.')
      : 'Each answer counts.';
  return (
    <section className="daily-stats" aria-label="Daily progress">
      <div className="daily-goal">
        <div className="section-heading">
          <h2>Daily goal</h2>
          <button
            className="edit-goal"
            aria-label="Edit daily goal"
            title="Edit daily goal"
            onClick={editGoal}
          >
            <Pencil size={16} />
          </button>
        </div>
        <div className={'goal-details' + (done ? ' reached' : '')}>
          <div
            className="goal-ring"
            role="progressbar"
            aria-label="Daily review goal"
            aria-valuenow={Math.min(todayReviewed, stats.dailyGoal)}
            aria-valuemax={stats.dailyGoal}
          >
            <svg viewBox="0 0 96 96" className="ring-track" aria-hidden="true">
              <circle cx="48" cy="48" r="42" />
              <circle
                cx="48"
                cy="48"
                r="42"
                pathLength="100"
                strokeDasharray={`${percent} 100`}
                strokeLinecap={percent ? 'round' : 'butt'}
              />
            </svg>
            {done ? <CircleCheck /> : <TargetArt />}
          </div>
          <div>
            <strong>
              {todayReviewed.toLocaleString()} <span>/ {stats.dailyGoal.toLocaleString()}</span>
            </strong>
            <p>{done ? 'Daily goal reached!' : 'Reviews today'}</p>
          </div>
        </div>
        {extra.length > 0 ? (
          <button className="link-btn" disabled={busy} onClick={() => start('typing', extra)}>
            Finish your goal · {remaining} {remaining === 1 ? 'review' : 'reviews'} <ArrowRight />
          </button>
        ) : (
          <p>{goalHint}</p>
        )}
      </div>
      <div className="streak">
        <div className="streak-line">
          <h2>
            <Fire /> {stats.longestStreakDays ? streak + '-day streak' : 'Start a streak'}
          </h2>
          {stats.longestStreakDays > 0 && (
            <span title="Your longest streak">
              <Trophy size={15} /> Best {stats.longestStreakDays}
            </span>
          )}
        </div>
        <div className="week" aria-label="This week">
          {week.map(({ day, active, today }, index) => {
            const label = new Date(day + 'T12:00:00').toLocaleDateString(undefined, {
              weekday: 'long',
              month: 'short',
              day: 'numeric',
            });
            const status = `${label}, ${active ? 'active' : 'no activity'}`;
            return (
              <div
                key={day}
                className={active ? 'active' : ''}
                aria-current={today ? 'date' : undefined}
                title={status}
                aria-label={status}
              >
                <span>{'MTWTFSS'[index]}</span>
                <i>{active ? <Fire /> : today ? <b /> : null}</i>
              </div>
            );
          })}
        </div>
        <p className="streak-hint">
          {active
            ? 'Come back tomorrow for day ' + (streak + 1) + '.'
            : streak
              ? 'Practice today to keep it going.'
              : 'Look up or review one word today.'}
        </p>
      </div>
    </section>
  );
}

function Level({ progress, detail = false }: { progress: Progress; detail?: boolean }) {
  const { level, xpInLevel, xpToNext } = progress;
  return (
    <section className="level-box" aria-label="Your level">
      <div className="level-line" key={level}>
        <Medal />
        <div>
          <h2>Level {level}</h2>
          <p>
            <Bolt /> {xpInLevel} / {XP_PER_LEVEL} XP
          </p>
        </div>
        {!detail && (
          <a href="#progress" aria-label="View progress">
            <ChevronRight />
          </a>
        )}
      </div>
      <progress value={xpInLevel} max={XP_PER_LEVEL} aria-label={`Level ${level} experience`} />
      <p>
        <strong>
          {Math.ceil(xpToNext / XP_PER_CORRECT)}{' '}
          {xpToNext > XP_PER_CORRECT ? 'correct answers' : 'correct answer'}
        </strong>{' '}
        to level&nbsp;{level + 1}
      </p>
    </section>
  );
}

function ModeCards({
  words,
  busy,
  start,
  review,
  addSentence,
}: Pick<DashboardProps, 'words' | 'busy' | 'start'> & {
  review: () => void;
  addSentence: () => void;
}) {
  const eligible = !words.length || words.some(canBuildSentence);
  const modes = [
    { label: 'Flashcards', sub: 'Flip and review', Art: CardsArt, action: review, theme: 'violet' },
    {
      label: 'Typing recall',
      sub: 'Spell from memory',
      Art: KeysArt,
      action: () => start('typing'),
      theme: 'mint',
    },
    {
      label: 'Sentence builder',
      sub: eligible ? 'Arrange the words' : 'Add a sentence',
      Art: PuzzleArt,
      action: eligible ? () => start('builder') : addSentence,
      theme: 'amber',
    },
  ];
  return (
    <section className="modes">
      <h2>Practice modes</h2>
      {!words.length && (
        <p className="starter-hint">Choosing a mode adds five starter words to your wordbook.</p>
      )}
      <div className="mode-grid">
        {modes.map(({ label, sub, Art, action, theme }) => (
          <button
            key={label}
            className={'mode-card ' + theme}
            onClick={action}
            disabled={busy}
            aria-description={
              words.length ? undefined : 'Adds five starter words and starts practice.'
            }
          >
            <Art />
            <div>
              <strong>{label}</strong>
              <p>{sub}</p>
            </div>
            <span>
              <ArrowRight size={17} />
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function StarterWords({ addSamples, busy }: { addSamples: () => void; busy: boolean }) {
  return (
    <section className="recents">
      <div className="section-heading">
        <h2>Starter words</h2>
        <button className="link-btn" onClick={addSamples} disabled={busy}>
          <Plus /> Add all five
        </button>
      </div>
      <div className="panel short-list">
        {samples.map((word) => (
          <div className="short-row" key={word.word}>
            <span className="letter" aria-hidden="true">
              {word.word[0]}
            </span>
            <div>
              <strong>{word.word}</strong>
              <small>{word.partOfSpeech}</small>
            </div>
            <p>{word.definition}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
const dailyWords = [
  [
    'serene',
    'adjective',
    'Calm, peaceful and untroubled.',
    'The lake was serene in the early light.',
  ],
  [
    'kindle',
    'verb',
    'To spark an interest or a feeling.',
    'One book can kindle a love of reading.',
  ],
  [
    'respite',
    'noun',
    'A short rest from something difficult.',
    'The quiet room offered a welcome respite.',
  ],
  [
    'vivid',
    'adjective',
    'So clear and detailed that it feels real.',
    'She has a vivid memory of the trip.',
  ],
  ['savor', 'verb', 'To enjoy something slowly and fully.', 'We sat outside to savor the evening.'],
  [
    'glimmer',
    'noun',
    'A faint, unsteady light or a small sign of hope.',
    'A glimmer of sunlight broke through the clouds.',
  ],
  [
    'nimble',
    'adjective',
    'Quick and light in movement or thought.',
    'The nimble fox leapt over the stream.',
  ],
  ['meander', 'verb', 'To follow a winding route.', 'The paths meander through the woods.'],
  ['solace', 'noun', 'Comfort in a time of sadness or worry.', 'She found solace in music.'],
  ['mellow', 'adjective', 'Pleasantly soft, warm or relaxed.', 'A mellow glow filled the room.'],
  ['ponder', 'verb', 'To think about something carefully.', 'He paused to ponder the question.'],
  ['haven', 'noun', 'A safe or peaceful place.', 'The garden became a haven for birds.'],
  [
    'radiant',
    'adjective',
    'Shining brightly or showing great joy.',
    'Her radiant smile put us at ease.',
  ],
  [
    'unravel',
    'verb',
    'To work out the meaning of something complicated.',
    'They began to unravel the mystery.',
  ],
];

function DailyWord({
  words,
  now,
  add,
  edit,
  busy,
  target,
}: {
  words: SavedWord[];
  now: number;
  add: (word: SavedWord) => void;
  edit: (word: SavedWord) => void;
  busy: boolean;
  target?: SavedWord;
}) {
  const index = Math.floor(Date.parse(studyDay(now)) / 86_400_000) % dailyWords.length;
  const [word, partOfSpeech, definition, example] = dailyWords[index];
  if (target && practiceKey(target.word) === word) return null;
  const existing = words.find((w) => practiceKey(w.word) === word);
  return (
    <section className="panel daily-word">
      <h2>
        <Sparkles />
        Word of the day
      </h2>
      <h3>{word}</h3>
      <em>{partOfSpeech}</em>
      <p>{definition}</p>
      <button
        className="link-btn"
        disabled={busy}
        onClick={() =>
          existing
            ? edit(existing)
            : add({ word, partOfSpeech, definition, example, phonetic: null, savedAt: Date.now() })
        }
      >
        {existing ? (
          <>
            <BookMarked /> In wordbook
          </>
        ) : (
          <>
            <Plus /> Add to wordbook
          </>
        )}
      </button>
    </section>
  );
}

export function Today(
  props: DashboardProps & {
    target?: SavedWord;
    unavailable: boolean;
    review: () => void;
    addSentence: () => void;
    edit: (item: SavedWord) => void;
    addSamples: () => void;
    add: (item: SavedWord) => void;
    now: number;
  },
) {
  return (
    <div className="today-layout">
      <div className="habit">
        <Level progress={props.progress} />
        <GoalAndStreak {...props} />
      </div>
      <div className="lesson-tools">
        <details key={props.words.length ? 'saved' : 'empty'}>
          <summary>
            <Layers3 /> More practice <ChevronDown />
          </summary>
          <div className="more-practice">
            <ModeCards {...props} />
            {!props.words.length && <StarterWords {...props} />}
            <DailyWord {...props} />
          </div>
        </details>
        <div className="shortcuts">
          {props.words.length > 0 && (
            <>
              <button
                className="link-btn"
                disabled={props.busy || props.unavailable}
                onClick={() => props.start('daily')}
              >
                <Play /> {props.progress.remaining ? 'Start daily session' : 'Practice again'}
              </button>
              <a className="link-btn recent-link" href="#wordbook">
                <BookMarked /> Recent words
              </a>
            </>
          )}
          <button className="link-btn" onClick={props.showHistory} disabled={props.busy}>
            <History /> History
          </button>
        </div>
      </div>
    </div>
  );
}

function ReviewPlan({
  words,
  now,
  remembered,
}: {
  words: SavedWord[];
  now: number;
  remembered: number;
}) {
  const dates = words.flatMap(({ srs }) => (srs && srs.status !== 'new' ? [srs.dueAt] : []));
  if (!dates.length) return null;
  const due = dates.filter((time) => time <= now).length;
  const next = new Date(dates.reduce((a, b) => Math.min(a, b)));
  return (
    <section className="review-plan">
      <h2>
        <CalendarClock aria-hidden="true" /> Next review
      </h2>
      {due ? (
        <a href="#today" className="link-btn">
          {due} {due === 1 ? 'word is' : 'words are'} ready <ArrowRight />
        </a>
      ) : (
        <time dateTime={next.toISOString()}>
          {next.toLocaleString(undefined, {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
          })}
        </time>
      )}
      <p>
        {remembered
          ? 'You recalled ' +
            remembered +
            (remembered === 1 ? ' word' : ' words') +
            ' on the first try on a later day.'
          : 'Come back on another day to see what you remember without hints.'}
      </p>
    </section>
  );
}

function WeeklyReviews({ progress }: { progress: Progress }) {
  const sum = progress.week.reduce((count, day) => count + day.reviews, 0);
  const max = Math.max(...progress.week.map((day) => day.reviews), 1);
  return (
    <section className="panel weekly-reviews">
      <h2>Reviews this week</h2>
      <p>
        {sum} {sum === 1 ? 'review' : 'reviews'} since Monday
      </p>
      <ol>
        {progress.week.map(({ day, today, reviews }, index) => {
          const height = Math.max(3, Math.round((reviews / max) * 72));
          const date = new Date(day + 'T12:00:00').toLocaleDateString(undefined, {
            weekday: 'long',
          });
          return (
            <li
              key={day}
              aria-current={today ? 'date' : undefined}
              aria-label={`${date}, ${reviews} reviews`}
            >
              <b>{reviews || '–'}</b>
              <svg viewBox="0 0 24 72" aria-hidden="true">
                <rect
                  x="3"
                  y={72 - height}
                  width="18"
                  height={height}
                  rx={Math.min(5, height / 2)}
                  fill={reviews ? 'currentColor' : '#e4e2f1'}
                />
              </svg>
              <span>{'MTWTFSS'[index]}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function WordMix({ overview }: { overview: Overview }) {
  const { total, newCount, mastered } = overview;
  const groups = [
    ['New', newCount, '#9879f4'],
    ['In practice', total - newCount - mastered, '#ffb24f'],
    ['Mastered', mastered, '#16b897'],
  ] as const;
  return (
    <section className="panel word-mix">
      <div className="section-heading">
        <h2>Wordbook</h2>
        <a href="#wordbook" className="link-btn">
          View all <ArrowRight />
        </a>
      </div>
      <svg viewBox="0 0 300 11" aria-hidden="true">
        <rect width="300" height="11" fill="var(--line)" />
        {groups.map(([name, count, color], i) => (
          <rect
            key={name}
            x={
              (groups.slice(0, i).reduce((sum, [, size]) => sum + size, 0) * 300) /
              Math.max(total, 1)
            }
            width={(count * 300) / Math.max(total, 1)}
            height="11"
            fill={color}
          />
        ))}
      </svg>
      <dl>
        {groups.map(([name, count, color]) => (
          <div key={name}>
            <dt>
              <svg width="10" height="10" aria-hidden="true">
                <circle cx="5" cy="5" r="5" fill={color} />
              </svg>
              {name}
            </dt>
            <dd>{count}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function ProgressPage(
  props: DashboardProps & {
    activity: ReturnType<typeof useWordProgress>;
    onPick: (word: SavedWord) => void;
    onHistory: (word: SavedWord) => void;
    onRevisit: (rows: RevisitRow[]) => void;
    now: number;
  },
) {
  const { stats, progress, overview, words, showHistory, start, busy, activity, onPick } = props;
  const { sessions: log, error, skills, revisit: weak } = activity;
  const [selection, setSelection] = useState<WordSkill | null>();
  const groups = (
    [
      ['meaning', 'Matched the meaning', 'Match a saved word with its definition.'],
      [
        'recall',
        'Recalled on the first try',
        'Type a word from its meaning or a gap in a sentence.',
      ],
      ['usage', 'Used in context', 'Build a sentence or choose a phrase or word form.'],
      [
        'later',
        'Remembered on another day',
        'Recall a word on a later day before seeing it in another exercise.',
      ],
    ] as const
  ).map(([key, label, hint]) => ({
    key,
    label,
    hint,
    group: words.filter((w) => skills.get(practiceKey(w.word))?.[key] === 'first'),
  }));
  const expanded =
    selection === undefined
      ? (groups.findLast((g) => g.group.length)?.key ?? 'meaning')
      : selection;
  const totals = [
    ['Words saved', overview.total],
    ['Mastered', overview.mastered],
    ['Reviews', stats.totalReviews],
    [
      'Accuracy',
      stats.totalReviews
        ? Math.round((100 * stats.correctReviews) / stats.totalReviews) + '%'
        : '—',
    ],
  ];
  const milestones = [
    {
      title: 'First steps',
      target: 1,
      count: stats.correctReviews,
      hint: '1 correct answer',
      Art: CardsArt,
    },
    {
      title: 'On a roll',
      target: 3,
      count: stats.longestStreakDays,
      hint: '3-day streak',
      Art: Fire,
    },
    { title: 'Centurion', target: 100, count: progress.xp, hint: '100 XP', Art: Medal },
    {
      title: 'Week of words',
      target: 7,
      count: stats.longestStreakDays,
      hint: '7-day streak',
      Art: TargetArt,
    },
  ];

  const revisitList = (
    <section className="panel focus-list">
      <div className="section-heading">
        <h2>Words to revisit</h2>
        <button className="link-btn" onClick={showHistory} disabled={busy}>
          <History /> History
        </button>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !log ? (
        <p>Opening practice history…</p>
      ) : weak.length ? (
        <RevisitList
          rows={weak}
          onRevisit={props.onRevisit}
          onHistory={props.onHistory}
          busy={busy}
        />
      ) : (
        <>
          <p>
            {log.length
              ? 'No recent misses left to revisit.'
              : 'Finish a practice exercise to see which words could use another try.'}
          </p>
          <button className="btn primary" disabled={busy} onClick={() => start('daily')}>
            {words.length ? 'Start daily session' : 'Add 5 words and start'} <ArrowRight />
          </button>
        </>
      )}
      <small>
        <LockKeyhole /> Practice history is encrypted on this device.
      </small>
    </section>
  );
  return (
    <div className="progress-layout">
      <div className="habit">
        <Level progress={progress} detail />
        <GoalAndStreak {...props} />
      </div>
      <div className="progress-main">
        <section className="skill-summary">
          <RecentPractice
            words={words}
            history={activity.history}
            now={props.now}
            onHistory={props.onHistory}
            busy={busy}
          />
          {weak.length > 0 && revisitList}
          <h2>Your words in practice</h2>
          {log &&
            (!words.length || !skills.size ? (
              <p>
                See which words you can recall and use in a sentence.{' '}
                <a href="#today" className="link-btn">
                  Practice a word <ArrowRight />
                </a>
              </p>
            ) : (
              <p>
                {log.length === 1
                  ? 'From your first session.'
                  : 'From your last ' + log.length + ' sessions.'}{' '}
                First-try results by skill. Select a word to practice it.
              </p>
            ))}
          {log &&
            skills.size > 0 &&
            groups.map(({ key, label, hint, group }) => {
              const open = expanded === key;
              return (
                <div key={key} className="progress-group">
                  <h3>
                    <button aria-expanded={open} onClick={() => setSelection(open ? null : key)}>
                      {label}
                      <progress aria-hidden="true" max={words.length} value={group.length} />
                      <span>
                        {group.length} of {words.length}
                      </span>
                      <ChevronDown />
                    </button>
                  </h3>
                  {open &&
                    (group.length ? (
                      <div className="progress-words">
                        {group.slice(0, 8).map((w) => (
                          <button disabled={busy} key={w.word} onClick={() => onPick(w)}>
                            {w.word}
                          </button>
                        ))}
                        {group.length > 8 && (
                          <a className="link-btn" href="#wordbook">
                            All words <ArrowRight />
                          </a>
                        )}
                      </div>
                    ) : (
                      <p>{hint}</p>
                    ))}
                </div>
              );
            })}
        </section>
        <dl className="panel totals">
          {totals.map(([label, amount]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{amount.toLocaleString()}</dd>
            </div>
          ))}
        </dl>
        <section>
          <div className="section-heading">
            <h2>Milestones</h2>
            <span>
              {milestones.filter((m) => m.count >= m.target).length} of {milestones.length} earned
            </span>
          </div>
          <div className="milestones">
            {milestones.map(({ title, count, target, hint, Art }) => (
              <div className={'panel milestone' + (count >= target ? ' earned' : '')} key={title}>
                <Art />
                <strong>{title}</strong>
                <p>{hint}</p>
                {count >= target ? (
                  <span>
                    <CircleCheck /> Earned
                  </span>
                ) : (
                  <span>
                    {count.toLocaleString()} / {target}
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
        {weak.length === 0 && revisitList}
        <details className="level-rule">
          <summary>How do I earn XP?</summary>
          <p>
            Each correct answer earns {XP_PER_CORRECT} XP, including a successful retry. Flashcards
            earn XP when you rate them Hard, Good or Easy. Every {XP_PER_LEVEL} XP unlocks another
            level.
          </p>
        </details>
      </div>
      <aside>
        <ReviewPlan
          words={words}
          now={props.now}
          remembered={groups.find((group) => group.key === 'later')!.group.length}
        />
        <WeeklyReviews progress={progress} />
        <WordMix overview={overview} />
      </aside>
    </div>
  );
}
