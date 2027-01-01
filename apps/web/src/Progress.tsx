import { accounts } from '../../../packages/account/src/account.ts';
import { useState } from 'react';
import { ChevronDown, ImageDown, Send } from 'lucide-react';
import {
  practiceKey,
  studyDay,
  weekRecap,
  type RevisitRow,
  type SavedWord,
  type WordSkill,
} from '@gloss/core';
import { usePng } from './usePng.ts';
import { PngSave } from './PngSave.tsx';
import { MedalShelf } from './Medals.tsx';
import { Goal } from './Goal.tsx';
import { LevelCard, Ranks } from './Level.tsx';
import { Activity } from './Activity.tsx';
import { minutes } from './books.ts';
import { PersonalBests } from './PersonalBests.tsx';
import { Collection, Forecast, Memory } from './Insights.tsx';
import { RevisitList } from './Revisit.tsx';
import { drawWeek, pictureBooks, type WeekPicture } from './shareWeek.ts';
import { RecentPractice } from './WordHistory.tsx';
import type { DashboardProps } from './MorePractice.tsx';
import type { useWordProgress } from './useWordProgress.ts';
import { Link } from './Link.tsx';
import './progress.css';

type PageProps = DashboardProps & {
  activity: ReturnType<typeof useWordProgress>;
  onPick: (word: SavedWord) => void;
  onHistory: (word: SavedWord) => void;
  onRevisit: (rows: RevisitRow[]) => void;
  now: number;
};

// A slower week is a fact, not a failure. Only a rise is counted out.
function change(now: number, before: number, past: boolean) {
  if (!before) return '';
  if (now > before)
    return (
      (now - before).toLocaleString() + ' more than ' + (past ? 'the week before' : 'last week')
    );
  return before.toLocaleString() + (past ? ' the week before' : ' by now last week');
}

// Lead with the most encouraging true sentence the data supports.
function headlineFor(recap: ReturnType<typeof weekRecap>) {
  const { now, before, remembered, past } = recap;
  const when = past ? ' last week' : ' this week';
  const words = (n: number) => n + (n === 1 ? ' word' : ' words');
  if (remembered) return words(remembered) + ' came back to you' + when;
  if (now.reviews && now.reviews > before.reviews && before.reviews)
    return 'Your busiest of two weeks, ' + now.reviews + ' reviews';
  if (now.added >= 3) return 'You collected ' + words(now.added) + when;
  if (now.reviews)
    return 'You reviewed ' + (now.reviews === 1 ? 'once' : now.reviews + ' times') + when;
  return now.active ? 'You looked something up' + when : 'A fresh week';
}

// The picture is the learner speaking, so it says “I”, not “you”.
const inFirstPerson = (line: string) =>
  line
    .replace(/ (this|last) week$/, '')
    .replace(/^You /, 'I ')
    .replace(/^Your /, 'My ')
    .replace(' to you', ' to me');

function WeekDownload({ picture }: { picture: WeekPicture }) {
  const { image, failed, retry } = usePng('gloss-week-' + picture.start + '.png', () =>
    drawWeek(picture),
  );
  if (failed)
    return (
      <p role="alert">
        Couldn’t prepare the picture.{' '}
        <button className="link-btn" onClick={retry}>
          Try again
        </button>
      </p>
    );
  if (!image)
    return (
      <button className="btn" disabled>
        <ImageDown />
        Preparing picture…
      </button>
    );
  return (
    <PngSave image={image}>
      <ImageDown /> {accounts ? 'Save picture with words' : 'Save as a picture'}
    </PngSave>
  );
}

function Week({ words, stats, activity, now, progress }: PageProps) {
  const recap = weekRecap(words, stats, activity.sessions ?? [], now);
  const { now: week, before, longest, past } = recap;
  const headline = headlineFor(recap);
  const start = recap.days[0].day;
  const practiced = words
    .filter((w) => studyDay(w.srs?.lastReviewedAt ?? w.savedAt) >= start)
    .sort((a, b) => (b.srs?.interval ?? 0) - (a.srs?.interval ?? 0));
  const facts: { label: string; value: string; note: string }[] = [
    {
      label: 'reviews',
      value: week.reviews.toLocaleString(),
      note: change(week.reviews, before.reviews, past),
    },
    { label: 'XP', value: week.xp.toLocaleString(), note: change(week.xp, before.xp, past) },
    { label: 'practicing', value: minutes(week.ms), note: '' },
    {
      label: 'new words',
      value: week.added.toLocaleString(),
      note: change(week.added, before.added, past),
    },
  ];
  const picture: WeekPicture = {
    start,
    headline: inFirstPerson(headline),
    facts: facts.map((f) => [f.label, f.value]),
    books: pictureBooks(practiced),
  };
  const [accuracy, previous] = [week, before].map((w) =>
    w.correct && w.reviews ? Math.round((100 * w.correct) / w.reviews) : 0,
  );
  const lines = [
    longest &&
      longest.days > 1 &&
      '“' + longest.word + '” came back after ' + longest.days + ' days.',
    accuracy > 0 &&
      accuracy +
        '% of answers were right' +
        (previous ? ', ' + previous + '% the week before.' : '.'),
    progress.streak > 1 && 'You’re on a ' + progress.streak + '-day streak.',
  ].filter(Boolean);
  return (
    <section className="week-recap" aria-label={past ? 'Last week' : 'This week'}>
      <div>
        <h2>{headline}</h2>
        {lines.length > 0 && <p>{lines.join(' ')}</p>}
        <div className="week-actions">
          {week.reviews > 0 && <WeekDownload key={JSON.stringify(picture)} picture={picture} />}
          {accounts && (
            <Link className="btn" to="friends" recap={past ? 'last-week' : 'week'}>
              <Send aria-hidden /> Share weekly recap
            </Link>
          )}
        </div>
      </div>
      <dl>
        {facts.map(({ label, value, note }) => (
          <div key={label}>
            <dd>{value}</dd>
            <dt>{label}</dt>
            <dd className="fact-note">{note}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Lifetime({ stats, progress, overview }: DashboardProps) {
  const totals = [
    ['Words saved', overview.total],
    ['Mastered', overview.mastered],
    ['Reviews', stats.totalReviews],
    [
      'Accuracy',
      stats.totalReviews
        ? Math.round((100 * stats.correctReviews) / stats.totalReviews) + '%'
        : '0%',
    ],
    ['Lookups', stats.totalLookups],
    ['Total XP', progress.xp],
  ] as const;
  return (
    <section className="card lifetime" aria-label="All time">
      <dl>
        {totals.map(([label, amount]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{amount.toLocaleString()}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function RankCard({ progress }: Pick<DashboardProps, 'progress'>) {
  return (
    <section className="card rank">
      <h2>Ranks</h2>
      <p>Every rank adds something to Pip, and it stays on.</p>
      <Ranks progress={progress} />
      <details className="level-rule">
        <summary>
          How do I earn XP? <ChevronDown />
        </summary>
        <table>
          <tbody>
            <tr>
              <th scope="row">Type a word or build a sentence from memory</th>
              <td>15</td>
            </tr>
            <tr>
              <th scope="row">Choose the right answer, or type with a hint</th>
              <td>10</td>
            </tr>
            <tr>
              <th scope="row">Match a pair, rate a flashcard, or fix a miss</th>
              <td>5</td>
            </tr>
            <tr>
              <th scope="row">Remember a word after a day, a week, 3 weeks or 2 months</th>
              <td>+5 to +30</td>
            </tr>
            <tr>
              <th scope="row">Each answer from the third in a row</th>
              <td>+3</td>
            </tr>
            <tr>
              <th scope="row">A round of five or more with no miss</th>
              <td>+15</td>
            </tr>
            <tr>
              <th scope="row">Reach your daily goal</th>
              <td>+20</td>
            </tr>
          </tbody>
        </table>
        <p>
          Repeating the same exercise on the same day earns 3, because waiting teaches you more.
        </p>
      </details>
    </section>
  );
}

function Skills({ words, activity, busy, onPick }: PageProps) {
  const { sessions: log, skills } = activity;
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
    selection === undefined ? groups.findLast((g) => g.group.length)?.key : selection;
  return (
    <section className="card skill-summary">
      <h2>Practice skills</h2>
      {log &&
        (!words.length || !skills.size ? (
          <p>
            Practice shows which words you can recall and use in a sentence.{' '}
            <Link to="today" className="link-btn">
              Practice a word
            </Link>
          </p>
        ) : (
          <p>
            {log.length === 1
              ? 'From your first session.'
              : 'From your last ' + log.length + ' sessions.'}{' '}
            First-try results.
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
                  <span className="skill-name">
                    {label}
                    <ChevronDown aria-hidden />
                  </span>
                  <span>
                    {group.length} of {words.length}
                  </span>
                  <progress aria-hidden="true" max={words.length} value={group.length} />
                </button>
              </h3>
              {open &&
                (group.length ? (
                  <div className="progress-words word-links">
                    {group.slice(0, 12).map((w) => (
                      <button disabled={busy} key={w.word} onClick={() => onPick(w)}>
                        {w.word}
                      </button>
                    ))}
                    {group.length > 12 && <Link to="wordbook">all words</Link>}
                  </div>
                ) : (
                  <p>{hint}</p>
                ))}
            </div>
          );
        })}
    </section>
  );
}

export function ProgressPage(props: PageProps) {
  const { stats, words, start, busy, activity, now, onHistory } = props;
  const { sessions: log, error, revisit: weak } = activity;
  const recent = activity.history.size > 0 && (
    <RecentPractice
      words={words}
      history={activity.history}
      now={now}
      onHistory={onHistory}
      busy={busy}
    />
  );
  return (
    <div className="progress-layout">
      <div className="progress-top">
        <Week {...props} />
        <LevelCard
          editStreak={props.editStreak}
          busy={busy}
          progress={props.progress}
          stats={stats}
          now={now}
        >
          <Goal stats={stats} progress={props.progress} busy={busy} edit={props.editGoal} />
        </LevelCard>
      </div>
      <Activity {...{ stats, words, busy, now, onHistory }} history={activity.history} />
      <Lifetime {...props} />

      <div className="progress-pair">
        <div className="review-column">
          <Forecast words={words} now={now} onOpen={onHistory} />
          {weak.length > 2 && recent}
        </div>
        <div className="review-column">
          <section className="card focus-list">
            <h2>Words to revisit {weak.length > 0 && <span>{weak.length}</span>}</h2>
            {error ? (
              <p role="alert">{error}</p>
            ) : !log ? (
              <p>Opening practice history…</p>
            ) : weak.length ? (
              <RevisitList
                compact
                rows={weak}
                onRevisit={props.onRevisit}
                onHistory={onHistory}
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
                  {words.length ? 'Start daily session' : 'Add 5 words and start'}
                </button>
              </>
            )}
          </section>
          {weak.length <= 2 && recent}
        </div>
      </div>
      {words.length > 0 && (
        <div className="progress-pair">
          <Memory words={words} now={now} onOpen={onHistory} />
          <Skills {...props} />
        </div>
      )}
      <Collection words={words} now={now} onOpen={onHistory} />
      <PersonalBests
        records={activity.records}
        longestStreak={stats.longestStreakDays}
        streak={props.progress.streak}
        onOpen={onHistory}
      />

      <MedalShelf progress={props.progress} share={accounts} />
      <RankCard progress={props.progress} />
    </div>
  );
}
