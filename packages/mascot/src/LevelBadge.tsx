import type { learningProgress } from '@gloss/core';
import { rankIndex } from './rank.ts';
import './badge.css';

type Progress = ReturnType<typeof learningProgress>;

// A rosette with the level in the middle and the way to the next one around it.
export function LevelBadge({ progress, size = 44 }: { progress: Progress; size?: number }) {
  const { level, xpInLevel, levelSize } = progress;
  const part = (100 * xpInLevel) / levelSize;
  return (
    <svg
      className="level-badge"
      data-rank={rankIndex(level)}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
    >
      <circle cx="32" cy="32" r="28" fill="none" stroke="var(--ring, #1b1d3f24)" strokeWidth="6" />
      <circle
        className="level-ring"
        cx="32"
        cy="32"
        r="28"
        fill="none"
        stroke="var(--rank)"
        strokeWidth="6"
        strokeLinecap="round"
        pathLength="100"
        strokeDasharray="100"
        strokeDashoffset={100 - part}
        transform="rotate(-90 32 32)"
      />
      <circle cx="32" cy="32" r="21.5" fill="var(--rank)" />
      <text x="32" y="33" textAnchor="middle" dominantBaseline="central">
        {level}
      </text>
    </svg>
  );
}
