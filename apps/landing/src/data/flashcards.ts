export type SRSRating = 'again' | 'hard' | 'good' | 'easy';

export interface FlashcardItem {
  ease: number;
  interval: number; // days
  repetitions: number;
  lapses: number;
}

export interface SM2Preview {
  intervalDays: number;
  label: string;
  ease: number;
  repetitions: number;
  lapses: number;
}

/** Authentic SM-2 scheduling math matching Gloss's spaced-repetition engine */
export function computeSM2Next(card: FlashcardItem, rating: SRSRating): SM2Preview {
  let { ease, interval, repetitions, lapses } = card;

  if (rating === 'again') {
    repetitions = 0;
    lapses += 1;
    ease = Math.max(1.3, Number((ease - 0.2).toFixed(2)));
    return { intervalDays: 0, label: '10m', ease, repetitions, lapses };
  }

  if (rating === 'hard') {
    ease = Math.max(1.3, Number((ease - 0.15).toFixed(2)));
    interval = repetitions === 0 ? 1 : Math.max(1, Math.round(interval * 1.2));
  } else if (rating === 'good') {
    if (repetitions === 0) interval = 1;
    else if (repetitions === 1) interval = 6;
    else interval = Math.max(1, Math.round(interval * ease));
    repetitions += 1;
  } else {
    interval = repetitions === 0 ? 4 : Math.max(4, Math.round(interval * ease * 1.3));
    ease = Math.min(3.2, Number((ease + 0.15).toFixed(2)));
    repetitions += 1;
  }

  const label = formatInterval(interval);
  return { intervalDays: interval, label, ease, repetitions, lapses };
}

// Review intervals here are whole days. Relearning is handled separately above.
function formatInterval(days: number) {
  if (days >= 365) return `${Number((days / 365).toFixed(1))}y`;
  if (days >= 30) return `${Math.round(days / 30)}mo`;
  if (days >= 14 || days === 7) return `${Math.round(days / 7)}w`;
  return `${days}d`;
}
