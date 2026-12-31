import {
  getDueWords,
  startMatch,
  startPractice,
  startRevisit,
  type PracticeSession,
  type PracticeRound,
  type RevisitRow,
  type SavedWord,
  type learningProgress,
  type XpLine,
} from '@gloss/core';
import type { OpenGame } from './DailyPuzzle.tsx';
import { dailyRecall } from './dailyRecall.ts';
import { practiceHistory, recordPractice, type Library } from './library.ts';

export type PracticePanel =
  | { kind: 'queue'; queue: SavedWord[]; id: number }
  | { kind: 'match'; match: PracticeRound }
  | {
      kind: 'practice';
      practice: PracticeRound;
      targeted?: true;
      challenge?: { earned: number; goal: number };
      initialGuess?: string;
      startingProgress?: ReturnType<typeof learningProgress>;
      initialGains?: XpLine[];
    }
  | { kind: 'history'; history: PracticeSession[] };

interface PracticeOptions {
  library: Library;
  words: SavedWord[];
  now: number;
  progress: ReturnType<typeof learningProgress>;
  open: (panel: PracticePanel) => void;
  run: (action: () => Promise<unknown>) => Promise<boolean>;
  starterWords: (message?: string, limit?: number) => Promise<SavedWord[]>;
  selectWord: (item?: SavedWord) => void;
  setBusy: (pending: boolean) => void;
  updatePractice: (library: Library, sessions: PracticeSession[]) => void;
}

export function practiceActions({
  library,
  words,
  now,
  progress,
  open,
  run,
  starterWords,
  selectWord,
  setBusy,
  updatePractice,
}: PracticeOptions) {
  function start(mode: PracticeSession['mode'], pool = words, challenge = false) {
    void run(async () => {
      const sessions = await practiceHistory(library);
      const collection = pool.length ? pool : await starterWords('', challenge ? 3 : 5);
      selectWord();
      const board = challenge
        ? dailyRecall(words.length ? words : collection, sessions, Date.now())
        : undefined;
      open({
        kind: 'practice',
        practice: startPractice(board?.remaining ?? collection, mode, sessions),
        challenge: board ? { earned: board.earned, goal: board.goal } : undefined,
      });
    });
  }

  function revisit(rows: RevisitRow[]) {
    void run(async () => {
      const practice = startRevisit(rows, words);
      selectWord();
      open({ kind: 'practice', practice, targeted: true });
    });
  }

  function review() {
    void run(async () => {
      const collection = words.length ? words : await starterWords();
      const due = getDueWords(collection, now);
      open({ kind: 'queue', queue: (due.length ? due : collection).slice(0, 10), id: Date.now() });
    });
  }

  function match() {
    void run(async () => {
      const collection = words.length ? words : await starterWords();
      open({ kind: 'match', match: startMatch(collection) });
    });
  }

  const play: OpenGame = (round, challenge, guess) =>
    void run(async () => {
      if (!guess) {
        open({ kind: 'practice', practice: round, challenge });
        return;
      }
      setBusy(true);
      try {
        const result = await recordPractice(
          round,
          guess,
          words.find((w) => w.word === round.questions[0].word),
        );
        updatePractice(result.library, result.sessions);
        open({
          kind: 'practice',
          practice: result.round,
          challenge,
          initialGuess: guess,
          initialGains: result.xp,
          startingProgress: progress,
        });
      } finally {
        setBusy(false);
      }
    });
  return { start, revisit, review, match, play, updatePractice };
}
