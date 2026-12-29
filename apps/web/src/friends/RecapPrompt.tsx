import { useMemo } from 'react';
import { ArrowRight } from 'lucide-react';
import type { LearningStats, PracticeSession } from '@gloss/core';
import { Link } from '../Link.tsx';
import { Artwork } from './PosterView.tsx';
import { recapSuggestion, describeCard } from './recap.ts';

export function RecapPrompt({
  stats,
  log,
  now,
}: {
  stats: LearningStats;
  log: PracticeSession[];
  now: number;
}) {
  const suggestion = useMemo(() => recapSuggestion(stats, log, now), [stats, log, now]);
  if (!suggestion) return null;
  const { card, choice } = suggestion;
  const headline =
    card.period === 'month'
      ? 'Last month in words'
      : card.period === 'week'
        ? 'Last week in words'
        : 'Your day in words';
  return (
    <Link to="friends" recap={choice} className="recap-prompt">
      <span aria-hidden="true">
        <Artwork card={card} mini />
      </span>
      <span>
        <strong>{headline}</strong>
        <small>{describeCard(card)}</small>
      </span>
      <b>
        Preview card <ArrowRight aria-hidden />
      </b>
    </Link>
  );
}
