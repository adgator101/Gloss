import { decryptPractice } from '../../../packages/account/src/journal.ts';
import { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_LEARNING_STATS,
  planRevisit,
  records,
  reviewLog,
  wordActivity,
  type PracticeSession,
} from '@gloss/core';
import type { Library } from './library.ts';

const empty: PracticeSession[] = [];

// Keep the decrypted view tied to its exact ciphertext. A restore or an edit
// in another tab must not display the previous wordbook's practice results.
export function useWordProgress(library: Library | undefined, now: number) {
  const vault = library?.practiceVault;
  const [loaded, setLoaded] = useState<{
    vault: string;
    sessions?: PracticeSession[];
    error?: string;
  }>();
  const current = loaded?.vault === vault ? loaded : undefined;
  useEffect(() => {
    if (vault === undefined || current) return;
    let active = true;
    void decryptPractice(vault)
      .then((sessions) => {
        if (active) setLoaded({ vault, sessions });
      })
      .catch(() => {
        if (active)
          setLoaded({
            vault,
            error: 'Could not unlock practice history. Your records are unchanged.',
          });
      });
    return () => {
      active = false;
    };
  }, [vault, current]);
  const sessions = vault === undefined ? empty : current?.sessions;
  const words = library?.savedWords;
  const stats = library?.stats;
  const activity = useMemo(() => {
    const results = wordActivity(words ?? [], sessions ?? [], now);
    return {
      ...results,
      revisit: planRevisit(results.revisit),
      reviews: reviewLog(words ?? [], sessions ?? []),
      records: records(words ?? [], stats ?? DEFAULT_LEARNING_STATS, sessions ?? []),
    };
  }, [words, stats, sessions, now]);

  return {
    ...activity,
    sessions,
    error: current?.error,
    updated: (vault: string, sessions: PracticeSession[]) => setLoaded({ vault, sessions }),
  };
}
