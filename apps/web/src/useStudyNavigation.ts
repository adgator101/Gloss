import { useCallback, useEffect, useState } from 'react';
import {
  focusSet,
  focusWord,
  type PracticeSession,
  type SavedWord,
  type PracticeAttempt,
} from '@gloss/core';
import { accounts } from '../../../packages/account/src/account.ts';
import { pages, wordKey } from './books.ts';
import { go, onNavigate, route } from './route.ts';

interface FocusSlot {
  word: string;
  savedAt: number;
  attempts?: PracticeAttempt[];
}

function planFocus(words: SavedWord[], first: SavedWord, now: number): FocusSlot[] {
  return focusSet(words, first, now).map(({ word, savedAt }) => ({ word, savedAt }));
}

const currentPage = () => {
  const id = route();
  if (accounts && (id === 'account' || id === 'link'))
    return { id: 'account', title: 'Account' } as const;
  return pages.find((page) => page.id === id) ?? pages[0];
};

export function useStudyNavigation(words: SavedWord[], now: number, clearNotice: () => void) {
  const [page, setPage] = useState(currentPage);
  const [selectedWord, setSelectedWord] = useState<string>();
  const [focusSlots, setFocusSlots] = useState<FocusSlot[]>([]);
  useEffect(() => {
    const navigate = () => {
      setPage(currentPage());
      if (route() !== 'practice') {
        setSelectedWord(undefined);
        setFocusSlots([]);
      }
      window.scrollTo(0, 0);
    };
    return onNavigate(navigate);
  }, []);

  const resumeFocus = useCallback((collection: SavedWord[]) => {
    const at = Date.now();
    const first = focusWord(collection, at);
    if (first) setFocusSlots(planFocus(collection, first, at));
  }, []);

  // Store only identities and completed outcomes for this view. Always read
  // the actual word and its schedule from the current library.
  const inSet = focusSlots.flatMap((slot) => {
    const item = words.find((w) => w.word === slot.word && w.savedAt === slot.savedAt);
    return item ? [{ item, attempts: slot.attempts }] : [];
  });
  const finished = inSet.flatMap(({ item, attempts }) => (attempts ? [{ item, attempts }] : []));
  const active = inSet.find((row) => !row.attempts)?.item;
  const focused = inSet.length > 0;
  const target = active ?? words.find((w) => wordKey(w) === selectedWord);

  function enterFocus(first: SavedWord) {
    setFocusSlots(planFocus(words, first, now));
    clearNotice();
    window.scrollTo(0, 0);
  }

  function exitFocus() {
    setSelectedWord(active ? wordKey(active) : undefined);
    if (!active && route() === 'practice') go('today', { replace: true });
    setFocusSlots([]);
    window.scrollTo(0, 0);
  }

  function advanceFocus(session: PracticeSession) {
    if (!active || !session.completedAt) return;
    setFocusSlots((slots) =>
      slots.map((slot) =>
        slot.word === active.word && slot.savedAt === active.savedAt
          ? { ...slot, attempts: session.attempts }
          : slot,
      ),
    );
    setSelectedWord(undefined);
    window.scrollTo(0, 0);
  }

  function studyWord(item: SavedWord) {
    go('practice');
    setSelectedWord(wordKey(item));
    clearNotice();
    window.scrollTo(0, 0);
  }

  const goHome = () => {
    setSelectedWord(undefined);
    window.scrollTo(0, 0);
  };

  function onRemove(item: SavedWord) {
    const key = wordKey(item);
    setSelectedWord((current) => (current === key ? undefined : current));
  }

  return {
    page,
    target,
    active,
    focused,
    finished,
    focusSize: inSet.length,
    enterFocus,
    exitFocus,
    advanceFocus,
    studyWord,
    resumeFocus,
    goHome,
    onRemove,
    selectWord: (item?: SavedWord) => setSelectedWord(item && wordKey(item)),
  };
}
