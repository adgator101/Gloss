import { ranks } from '@gloss/core';
import { createContext } from 'react';

// What Pip wears from each rank on. Everything earned stays on.
export const gear = [
  'a first book',
  'reading glasses',
  'a pencil',
  'a bow tie',
  'a beret',
  'a scarf',
  'a golden book',
  'a crown',
];
export const rankIndex = (level: number) => ranks.findLastIndex((rank) => rank.level <= level);
export const withArticle = (title: string) => (/^[AE]/.test(title) ? 'an ' : 'a ') + title;
export const gearAt = (level: number) => gear[rankIndex(level)];

// Pip dresses for the learner's own level everywhere in Studio.
export const PipLevel = createContext(1);
