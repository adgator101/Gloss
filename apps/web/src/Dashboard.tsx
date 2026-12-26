import { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookMarked,
  ChevronRight,
  CircleCheck,
  Clock3,
  Compass,
  History,
  Layers3,
  LockKeyhole,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Trophy,
} from 'lucide-react';
import {
  canBuildSentence,
  computeWordStats,
  decryptPractice,
  getWordSRS,
  learningProgress,
  practiceKey,
  practiceStats,
  studyDay,
  XP_PER_CORRECT,
  XP_PER_LEVEL,
  type LearningStats,
  type PracticeSession,
  type SavedWord,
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
  const reviewsLeft = `${remaining} more ${remaining === 1 ? 'review' : 'reviews'}`;
  return (
    <section className="panel daily-stats" aria-label="Daily progress">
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
      <div className="streak-line">
        <h2>
          <Fire /> {streak}-day streak
        </h2>
        <span title="Your longest streak">
          <Trophy size={15} /> Best {stats.longestStreakDays}
        </span>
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
        {extra.length ? (
          <button className="link-btn" disabled={busy} onClick={() => start('typing', extra)}>
            Finish your goal · {remaining} {remaining === 1 ? 'review' : 'reviews'} <ArrowRight />
          </button>
        ) : active ? (
          done ? (
            'Come back tomorrow to keep it going.'
          ) : (
            `${reviewsLeft} to reach your goal.`
          )
        ) : streak ? (
          'Review or look up a word to keep it going.'
        ) : (
          'Review or look up a word to start a streak.'
        )}
      </p>
    </section>
  );
}

function Level({ progress, detail = false }: { progress: Progress; detail?: boolean }) {
  const { level, xpInLevel, xpToNext } = progress;
  return (
    <section className="panel level-box" aria-label="Your level">
      <div className="level-line">
        <Medal />
        <div>
          <h2>Level {level}</h2>
          <p>
            <Bolt /> {progress.xp.toLocaleString()} XP earned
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
        <strong>{xpToNext} XP</strong> to level {level + 1}
      </p>
      {detail && (
        <p className="level-rule">
          Earn {XP_PER_CORRECT} XP for every correct answer, including a successful retry. A
          flashcard earns XP when you rate it Hard, Good or Easy.
        </p>
      )}
    </section>
  );
}

function Quest({
  words,
  progress,
  overview,
  busy,
  start,
}: Pick<DashboardProps, 'words' | 'progress' | 'overview' | 'busy' | 'start'>) {
  const empty = !words.length;
  const reached = !progress.remaining;
  const title = reached
    ? 'Daily goal reached!'
    : !progress.streak
      ? 'Start your streak'
      : progress.todayReviewed
        ? 'Keep it going'
        : 'Keep your streak';
  return (
    <section className="quest" aria-label="Daily session">
      <img className="quest-landscape" src="./quest.svg" alt="" fetchPriority="high" />
      <i className="glint" />
      <i className="glint" />
      <i className="glint" />
      <div className="quest-copy">
        <div className="eyebrow">
          <Compass size={18} /> Daily session
        </div>
        <h2>{title}</h2>
        <p>
          {empty
            ? 'Add 5 starter words and practice them.'
            : reached
              ? 'Try another round for extra XP.'
              : overview.due
                ? `${overview.due} ${overview.due === 1 ? 'word is' : 'words are'} ready for review.`
                : 'Practice a mix of your saved words.'}
        </p>
        <div className="quest-meta">
          <span>
            <Layers3 /> 8 exercises
          </span>
          <span>
            <Clock3 /> 5–10 min
          </span>
          <span>
            <Bolt /> Up to {8 * XP_PER_CORRECT} XP
          </span>
        </div>
        <button className="quest-start" disabled={busy} onClick={() => start('daily')}>
          <Play size={17} fill="currentColor" />{' '}
          {reached ? 'Practice again' : 'Start daily session'}
        </button>
      </div>
    </section>
  );
}

function ModeCards({
  words,
  busy,
  start,
  showHistory,
  review,
  addSentence,
}: Pick<DashboardProps, 'words' | 'busy' | 'start' | 'showHistory'> & {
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
      <div className="section-heading">
        <h2>Practice modes</h2>
        <button className="link-btn" onClick={showHistory} disabled={busy}>
          <History /> History
        </button>
      </div>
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

export function RecentWords({
  words,
  edit,
  addSamples,
  busy,
  now,
}: {
  words: SavedWord[];
  edit: (word: SavedWord) => void;
  addSamples: () => void;
  busy: boolean;
  now: number;
}) {
  const empty = !words.length;
  const recent = empty ? samples : [...words].sort((a, b) => b.savedAt - a.savedAt).slice(0, 5);
  return (
    <section className="recents">
      <div className="section-heading">
        <h2>{empty ? 'Starter words' : 'Recent words'}</h2>
        {empty ? (
          <button className="link-btn" onClick={addSamples} disabled={busy}>
            <Plus /> Add all five
          </button>
        ) : (
          <a className="link-btn" href="#wordbook">
            View all <ArrowRight />
          </a>
        )}
      </div>
      <div className="panel short-list">
        {recent.map((word) => {
          const status = getWordSRS(word, now).status;
          const contents = (
            <>
              <span className="letter" aria-hidden="true">
                {Array.from(word.word)[0]}
              </span>
              <div>
                <strong>{word.word}</strong>
                <small>{word.partOfSpeech}</small>
              </div>
              <p>{word.definition}</p>
            </>
          );
          return empty ? (
            <div className="short-row" key={word.word}>
              {contents}
            </div>
          ) : (
            <button className="short-row" key={word.word} onClick={() => edit(word)}>
              {contents}
              <span className={'status ' + status}>{status}</span>
              <ChevronRight size={16} />
            </button>
          );
        })}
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
}: {
  words: SavedWord[];
  now: number;
  add: (word: SavedWord) => void;
  edit: (word: SavedWord) => void;
  busy: boolean;
}) {
  const index = Math.floor(Date.parse(studyDay(now)) / 86_400_000) % dailyWords.length;
  const [word, partOfSpeech, definition, example] = dailyWords[index];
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
      <Quest {...props} />
      <ModeCards {...props} />
      <RecentWords {...props} />
      <aside>
        <GoalAndStreak {...props} />
        <Level progress={props.progress} />
        <DailyWord {...props} />
      </aside>
    </div>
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

export function ProgressPage(props: DashboardProps & { practiceVault?: string }) {
  const { stats, progress, overview, words, showHistory, start, busy, practiceVault } = props;
  const [log, setLog] = useState<PracticeSession[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void decryptPractice(practiceVault)
      .then((result) => {
        if (active) {
          setLog(result);
          setError('');
        }
      })
      .catch(() => {
        if (active) {
          setLog(undefined);
          setError('Could not unlock this device’s practice history.');
        }
      });
    return () => {
      active = false;
    };
  }, [practiceVault]);

  const saved = new Map(words.map((word) => [practiceKey(word.word), word]));
  const weak = practiceStats(log?.slice(0, 10) ?? []).flatMap((row) => {
    const item = saved.get(practiceKey(row.word));
    return row.misses && item ? [{ ...row, item }] : [];
  });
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

  return (
    <div className="progress-layout">
      <div className="progress-main">
        <Level progress={progress} detail />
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
            <>
              <p>Missed on the first try in your last 10 sessions</p>
              <ul>
                {weak.slice(0, 5).map((row) => (
                  <li key={row.word}>
                    <strong>{row.item.word}</strong>
                    <span>
                      {row.misses} of {row.attempts} missed
                    </span>
                  </li>
                ))}
              </ul>
              <button
                className="btn primary"
                disabled={busy}
                onClick={() =>
                  start(
                    'daily',
                    weak.map((row) => row.item),
                  )
                }
              >
                Practice missed words <ArrowRight />
              </button>
            </>
          ) : (
            <>
              <p>
                {log.length
                  ? 'No missed words in your recent sessions.'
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
      </div>
      <aside>
        <GoalAndStreak {...props} />
        <WeeklyReviews progress={progress} />
        <WordMix overview={overview} />
      </aside>
    </div>
  );
}
