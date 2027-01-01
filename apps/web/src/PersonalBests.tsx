import {
  ArrowUpRight,
  Brain,
  CalendarCheck,
  Clock3,
  Flame,
  Layers,
  Timer,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { studyDay, type SavedWord } from '@gloss/core';
import { minutes } from './books.ts';
import type { useWordProgress } from './useWordProgress.ts';

type Props = {
  records: ReturnType<typeof useWordProgress>['records'];
  longestStreak: number;
  streak: number;
  onOpen: (word: SavedWord) => void;
};
type RecordItem = {
  label: string;
  value: ReactNode;
  note: ReactNode;
  icon: LucideIcon;
  color: 'blue' | 'orange' | 'green' | 'gold';
};

const days = (n: number) => n + (n === 1 ? ' day' : ' days');
const date = (day: string) =>
  new Date(day + 'T12:00:00').toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

function ActivityHours({ hours, peak }: { hours: number[]; peak: number }) {
  return (
    <svg
      className="record-hours"
      viewBox="0 0 144 30"
      role="img"
      aria-label={'Answers by hour, peaking at ' + hours[peak] + ' answers'}
    >
      {hours.map((n, i) => {
        const height = Math.max(3, (30 * n) / hours[peak]);
        return (
          <rect
            key={i}
            x={i * 6}
            y={30 - height}
            width="4"
            height={height}
            rx="2"
            fill={i === peak ? 'var(--brand)' : n ? '#9eb2fa' : 'var(--edge)'}
          >
            <title>
              {i}:00 · {n} answers
            </title>
          </rect>
        );
      })}
    </svg>
  );
}

export function PersonalBests({ records, longestStreak, streak, onOpen }: Props) {
  const { memory, fastest, match, best, toughest, hour, hours, ms } = records;
  const link = (word: SavedWord) => (
    <button type="button" onClick={() => onOpen(word)}>
      {word.word}
    </button>
  );
  const wins: RecordItem[] = [];
  if (best)
    wins.push({
      label: 'Biggest day',
      value: best.reviews + (best.reviews === 1 ? ' review' : ' reviews'),
      note: date(best.day),
      icon: CalendarCheck,
      color: 'blue',
    });
  if (longestStreak)
    wins.push({
      label: 'Longest streak',
      value: days(longestStreak),
      note: streak === longestStreak ? 'Current streak' : 'Days in a row',
      icon: Flame,
      color: 'orange',
    });
  if (memory)
    wins.push({
      label: 'Longest memory',
      value: days(memory.days),
      note: <>You recalled {link(memory.word)} after a break.</>,
      icon: Brain,
      color: 'green',
    });
  if (fastest)
    wins.push({
      label: 'Fastest recall',
      value: (fastest.ms / 1000).toFixed(1) + ' s',
      note: <>You typed {link(fastest.word)} without a hint.</>,
      icon: Zap,
      color: 'gold',
    });
  if (match)
    wins.push({
      label: 'Best Match time',
      value: (match.ms / 1000).toFixed(1) + ' s',
      note: 'Six pairs · ' + date(studyDay(match.at)),
      icon: Layers,
      color: 'blue',
    });
  const patterns = toughest || hour !== undefined || ms >= 60000;
  if (!wins.length && !patterns) return null;
  const lapses = toughest?.srs?.lapses ?? 0;
  return (
    <section className="card records">
      {wins.length > 0 && (
        <>
          <h2>Personal bests</h2>
          <dl className="record-wins">
            {wins.map(({ label, value, note, icon: Icon, color }) => (
              <div key={label} data-tone={color}>
                <dt>
                  <span>
                    <Icon aria-hidden="true" />
                  </span>
                  {label}
                </dt>
                <dd>{value}</dd>
                <dd className="record-note">{note}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {patterns && (
        <>
          <h2>Practice patterns</h2>
          <dl className="record-patterns">
            {ms >= 60000 && (
              <div>
                <dt>
                  <Timer aria-hidden="true" />
                  Active practice
                </dt>
                <dd>{minutes(ms)}</dd>
                <dd className="record-note">Time answering, excluding pauses</dd>
              </div>
            )}
            {hour !== undefined && (
              <div>
                <dt>
                  <Clock3 aria-hidden="true" />
                  Most active hour
                </dt>
                <dd className="record-peak">
                  {new Date(2026, 0, 1, hour).toLocaleTimeString(undefined, {
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                  <ActivityHours hours={hours} peak={hour} />
                </dd>
                <dd className="record-note">
                  {hours[hour]} {hours[hour] === 1 ? 'answer' : 'answers'} during this hour
                </dd>
              </div>
            )}
            {toughest && (
              <div>
                <dt>
                  <Brain aria-hidden="true" />
                  Toughest word
                </dt>
                <dd>
                  <button
                    type="button"
                    className="record-word"
                    onClick={() => onOpen(toughest)}
                    aria-label={'View practice history for ' + toughest.word}
                  >
                    {toughest.word}
                    <ArrowUpRight aria-hidden="true" />
                  </button>
                </dd>
                <dd className="record-note">
                  Missed {lapses} {lapses === 1 ? 'time' : 'times'} in review
                </dd>
              </div>
            )}
          </dl>
        </>
      )}
    </section>
  );
}
