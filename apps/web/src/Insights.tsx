import { useState, type CSSProperties, type PointerEvent } from 'react';
import {
  alphabet,
  collectionGrowth,
  getWordSRS,
  practiceKey,
  recallChance,
  reviewForecast,
  studyDay,
  wordSources,
  type SavedWord,
} from '@gloss/core';
import { clothFor, minutes } from './books.ts';
import type { useWordProgress } from './useWordProgress.ts';
import type { DashboardProps } from './MorePractice.tsx';

const shortDate = (day: string) =>
  new Date(day + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
type Open = (word: SavedWord) => void;

// Every practiced word as a dot, placed by how likely it is to come back.
export function Memory({ words, now, onOpen }: { words: SavedWord[]; now: number; onOpen: Open }) {
  const [hover, setHover] = useState<string>();
  const known = words
    .flatMap((word) => {
      const chance = recallChance(word.srs, now);
      return chance === undefined ? [] : [{ word, chance }];
    })
    .sort((a, b) => a.chance - b.chance);
  const expected = Math.round(known.reduce((sum, row) => sum + row.chance, 0));
  if (known.length < 3)
    return (
      <section className="card memory">
        <h2>Memory estimate</h2>
        <p>Practice a few words and this shows which ones are fading, before they’re gone.</p>
      </section>
    );
  // Almost everything scheduled sits between a coin toss and certain.
  const floor = 0.5;
  const bins = 20;
  const stacks = Array.from({ length: bins }, () => [] as typeof known);
  for (const row of known) {
    const place = Math.floor(((row.chance - floor) / (1 - floor)) * bins);
    stacks[Math.max(0, Math.min(bins - 1, place))].push(row);
  }
  const tallest = Math.max(...stacks.map((s) => s.length));
  const size = Math.min(26, 190 / Math.min(40, tallest));
  const active = known.find((r) => r.word.word === hover);
  const point = (e: PointerEvent) => {
    const id = (e.target as Element).getAttribute('data-word');
    setHover(id ?? undefined);
  };
  return (
    <section className="card memory">
      <h2>
        You could recall about {expected} of {known.length} words
      </h2>
      <p>Estimated from your review dates and results.</p>
      <div className="memory-grid">
        <div>
          <h3>Fading first</h3>
          <ul className="fading">
            {known.slice(0, 6).map(({ word, chance }) => (
              <li key={word.word}>
                <button onClick={() => onOpen(word)}>
                  <strong>{word.word}</strong>
                  <progress aria-hidden="true" value={chance} max={1} />
                  <span>{Math.round(chance * 100)}%</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <details className="memory-chart">
          <summary>Recall distribution</summary>
          <p>
            {tallest > 40
              ? 'Taller columns mean more words at that recall estimate.'
              : 'Each dot is a word you’ve practiced. They drift left until you review them.'}
          </p>
          <div className="dots">
            <svg
              viewBox="0 0 600 214"
              role="img"
              aria-label={'Estimated memory for ' + known.length + ' practiced words'}
              onPointerMove={point}
              onPointerLeave={() => setHover(undefined)}
              onClick={(e) => {
                const id = (e.target as Element).getAttribute('data-word');
                const row = known.find((r) => r.word.word === id);
                if (row) onOpen(row.word);
              }}
            >
              <line x1="0" x2="600" y1="206" y2="206" stroke="var(--ink)" strokeWidth="2" />
              {stacks.map((stack, x) =>
                tallest > 40 ? (
                  <rect
                    key={x}
                    x={x * 30 + 3}
                    y={206 - (190 * stack.length) / tallest}
                    width="24"
                    height={(190 * stack.length) / tallest}
                    rx="4"
                    fill="var(--noun)"
                  >
                    <title>{stack.length} words</title>
                  </rect>
                ) : (
                  stack.map(({ word }, y) => (
                    <circle
                      key={word.word}
                      data-word={word.word}
                      data-cloth={clothFor(word)}
                      className={hover === word.word ? 'on' : ''}
                      cx={x * 30 + 15}
                      cy={206 - size * (y + 0.62)}
                      r={size / 2 - 1}
                      fill="var(--cloth)"
                    />
                  ))
                ),
              )}
            </svg>
            <div className="dot-axis">
              <span>50% or less</span>
              <span className="dot-name">
                {active
                  ? active.word.word + ', ' + Math.round(active.chance * 100) + '% likely'
                  : ''}
              </span>
              <span>100%</span>
            </div>
          </div>
        </details>
      </div>
    </section>
  );
}

export function Forecast({
  words,
  now,
  onOpen,
}: {
  words: SavedWord[];
  now: number;
  onOpen: Open;
}) {
  const rows = reviewForecast(words, now);
  const peak = Math.max(1, ...rows.map((r) => r.words.length));
  const [selected, setSelected] = useState<string>();
  const row = rows.find((r) => r.day === selected) ?? rows.find((r) => r.words.length) ?? rows[0];
  const total = rows.reduce((sum, row) => sum + row.words.length, 0);

  const next = words.reduce((min, word) => {
    const srs = getWordSRS(word, now);
    return srs.status !== 'new' && srs.dueAt > now ? Math.min(min, srs.dueAt) : min;
  }, Infinity);
  return (
    <section className="card forecast">
      <h2>The next two weeks</h2>
      <p>
        {total
          ? total + (total === 1 ? ' review scheduled.' : ' reviews scheduled.')
          : Number.isFinite(next)
            ? 'No reviews in the next 14 days.'
            : 'Practice a word to schedule your first review.'}
        {Number.isFinite(next) && !rows[0].words.length && (
          <>
            {' '}
            Next up on{' '}
            <time dateTime={new Date(next).toISOString()}>
              {new Date(next).toLocaleString(undefined, {
                day: 'numeric',
                month: 'short',
                hour: 'numeric',
                minute: '2-digit',
              })}
            </time>
            .
          </>
        )}
      </p>
      {total > 0 && (
        <>
          <div className="forecast-bars" role="group" aria-label="Reviews by day">
            {rows.map(({ day, words }, i) => {
              const date = new Date(day + 'T12:00:00');
              const count = words.length;
              return (
                <button key={day} aria-pressed={day === row.day} onClick={() => setSelected(day)}>
                  <span className="sr-only">
                    {i === 0 ? 'Today, ' : ''}
                    {date.toLocaleDateString(undefined, {
                      weekday: 'long',
                      month: 'short',
                      day: 'numeric',
                    })}
                    , {count} {count === 1 ? 'review' : 'reviews'}
                  </span>
                  <span
                    aria-hidden="true"
                    className="bar"
                    style={{ '--part': count / peak } as CSSProperties}
                  >
                    {count > 0 && <b>{count.toLocaleString(undefined, { notation: 'compact' })}</b>}
                  </span>
                  <span aria-hidden="true">
                    {date.toLocaleDateString(undefined, { weekday: 'narrow' })}
                  </span>
                  <strong aria-hidden="true">{date.getDate()}</strong>
                </button>
              );
            })}
          </div>
          <div className="forecast-day" aria-live="polite">
            <b>{row.day === rows[0].day ? 'Today' : shortDate(row.day)}</b>
            <span>
              {row.words.length
                ? row.words.length + (row.words.length === 1 ? ' word' : ' words')
                : 'Nothing due'}
            </span>
            {row.words.length > 0 && (
              <div className="word-links">
                {row.words.slice(0, 4).map((word) => (
                  <button key={word.word} onClick={() => onOpen(word)}>
                    {word.word}
                  </button>
                ))}
                {row.words.length > 4 && <small>+{row.words.length - 4} more</small>}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function Growth({ words, now }: { words: SavedWord[]; now: number }) {
  const points = collectionGrowth(words, now);
  const [at, setAt] = useState<number>();
  if (points.length < 2) return null;
  const [w, h] = [600, 170];
  const top = points.at(-1)!.total;
  const x = (i: number) => (i * w) / (points.length - 1);
  const y = (n: number) => h - 4 - ((h - 24) * n) / Math.max(1, top);
  const line = points.map(
    (p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.total).toFixed(1),
  );
  const shown = points[at ?? points.length - 1];
  return (
    <div className="growth">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={'Words saved over time, from ' + points[0].total + ' to ' + top}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const part = (e.clientX - box.left) / box.width;
          setAt(Math.max(0, Math.min(points.length - 1, Math.round(part * (points.length - 1)))));
        }}
        onPointerLeave={() => setAt(undefined)}
      >
        <path d={line.join('') + `L${w} ${h}L0 ${h}Z`} fill="#2f55e01f" />
        <path d={line.join('')} fill="none" stroke="var(--noun)" strokeWidth="3" />
        {at !== undefined && (
          <line x1={x(at)} x2={x(at)} y1="0" y2={h} stroke="var(--ink)" strokeWidth="1.5" />
        )}
        <circle
          cx={Math.min(w - 6, x(at ?? points.length - 1))}
          cy={y(shown.total)}
          r="6"
          fill="var(--noun)"
          stroke="white"
          strokeWidth="2"
        />
      </svg>
      <p>
        <b>{shown.total}</b> {shown.total === 1 ? 'word' : 'words'}{' '}
        {at === undefined ? 'today' : 'by ' + shortDate(shown.day)}
        <span>since {shortDate(points[0].day)}</span>
      </p>
    </div>
  );
}

export function Collection({
  words,
  now,
  onOpen,
}: {
  words: SavedWord[];
  now: number;
  onOpen: Open;
}) {
  const [letter, setLetter] = useState<string>();
  const [host, setHost] = useState<string>();
  if (!words.length) return null;
  const letters = alphabet(words);
  const missing = letters.filter((l) => !l.words.length).map((l) => l.letter);
  const sources = wordSources(words);
  const chosen = letters.find((l) => l.letter === letter)?.words ?? [];
  const longest = words.reduce((a, b) => (b.word.length > a.word.length ? b : a));
  const top = sources[0]?.words.length ?? 1;
  const from = sources.find((s) => s.host === host)?.words ?? [];
  return (
    <section className="card collection-facts">
      <h2>Your collection</h2>
      <div className="facts-grid">
        <div>
          <h3>How it grew</h3>
          <Growth words={words} now={now} />
        </div>
        <div>
          <h3>
            {missing.length
              ? 'Letters: ' + (26 - missing.length) + ' of 26'
              : 'A word for every letter'}
          </h3>
          <div className="letters" role="group" aria-label="Words by first letter">
            {letters.map(({ letter: name, words }) => (
              <button
                key={name}
                disabled={!words.length}
                aria-pressed={name === letter}
                aria-label={name.toUpperCase() + ', ' + words.length}
                onClick={() => setLetter(name === letter ? undefined : name)}
              >
                {name.toUpperCase()}
              </button>
            ))}
          </div>
          <div className="word-links">
            {chosen.length ? (
              chosen.slice(0, 12).map((w) => (
                <button key={w.word} onClick={() => onOpen(w)}>
                  {w.word}
                </button>
              ))
            ) : (
              <p>
                {missing.length
                  ? 'Still looking for ' + missing.slice(0, 8).join(', ').toUpperCase() + '.'
                  : 'Pick a letter to see its words.'}{' '}
                Your longest is “{longest.word}”.
              </p>
            )}
          </div>
        </div>
        {sources.length > 0 && (
          <div>
            <h3>Where you found them</h3>
            <ol className="sources">
              {sources.slice(0, 6).map((source) => (
                <li key={source.host}>
                  <button
                    aria-expanded={source.host === host}
                    onClick={() => setHost(source.host === host ? undefined : source.host)}
                  >
                    <span>{source.host}</span>
                    <i style={{ width: 4 + (source.words.length * 96) / top + '%' }} />
                    <b>{source.words.length}</b>
                  </button>
                  {source.host === host && (
                    <div className="word-links">
                      {from.slice(0, 12).map((w) => (
                        <button key={w.word} onClick={() => onOpen(w)}>
                          {w.word}
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </section>
  );
}

const hourName = (hour: number) =>
  new Date(2026, 0, 1, hour).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

export function Records({
  records,
  stats,
  onOpen,
}: Pick<DashboardProps, 'stats'> & {
  records: ReturnType<typeof useWordProgress>['records'];
  onOpen: Open;
}) {
  const { memory, fastest, match, best, toughest, hour, ms } = records;
  const link = (word: SavedWord) => (
    <button key={practiceKey(word.word)} onClick={() => onOpen(word)}>
      {word.word}
    </button>
  );
  const rows = [
    memory && {
      label: 'Longest memory',
      value: memory.days + (memory.days === 1 ? ' day' : ' days'),
      note: <>You recalled {link(memory.word)} after that long without it.</>,
    },
    fastest && {
      label: 'Fastest recall',
      value: (fastest.ms / 1000).toFixed(1) + ' s',
      note: <>From clue to {link(fastest.word)}, typed.</>,
    },
    match && {
      label: 'Best Match time',
      value: (match.ms / 1000).toFixed(1) + ' s',
      note: <>Six pairs on {shortDate(studyDay(match.at))}.</>,
    },
    best && {
      label: 'Biggest day',
      value: best.reviews + (best.reviews === 1 ? ' review' : ' reviews'),
      note: <>On {shortDate(best.day)}.</>,
    },
    stats.longestStreakDays > 0 && {
      label: 'Longest streak',
      value: stats.longestStreakDays + (stats.longestStreakDays === 1 ? ' day' : ' days'),
      note: <>One lookup or review a day keeps it going.</>,
    },
    toughest && {
      label: 'Toughest word',
      value: link(toughest),
      note: (
        <>
          Missed {toughest.srs!.lapses} {toughest.srs!.lapses === 1 ? 'time' : 'times'}. Try a new
          sentence for it.
        </>
      ),
    },
    hour !== undefined && {
      label: 'Your hour',
      value: hourName(hour),
      note: <>You answer most questions around then.</>,
    },
    ms >= 60_000 && {
      label: 'Time spent',
      value: minutes(ms),
      note: <>Answering, not counting pauses.</>,
    },
  ].filter((row) => !!row);
  if (!rows.length) return null;
  return (
    <section className="card records">
      <h2>Personal bests</h2>
      <dl>
        {rows.map(({ label, value, note }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
            <dd className="record-note">{note}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
