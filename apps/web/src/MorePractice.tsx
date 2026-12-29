import { ChevronDown, Play, Plus } from 'lucide-react';
import {
  computeWordStats,
  learningProgress,
  type LearningStats,
  type PracticeSession,
  type SavedWord,
} from '@gloss/core';
import { samples } from './library.ts';

type Start = (mode: PracticeSession['mode'], pool?: SavedWord[], challenge?: boolean) => void;

export interface DashboardProps {
  stats: LearningStats;
  progress: ReturnType<typeof learningProgress>;
  overview: ReturnType<typeof computeWordStats>;
  words: SavedWord[];
  busy: boolean;
  start: Start;
  editGoal: () => void;
  editStreak: () => void;
}

export function StarterWords({ addSamples, busy }: { addSamples: () => void; busy: boolean }) {
  return (
    <section className="starters">
      <div className="section-heading">
        <h2>Starter words</h2>
        <button className="link-btn" onClick={addSamples} disabled={busy}>
          <Plus /> Add all five
        </button>
      </div>
      <div className="short-list">
        {samples.map((word) => (
          <div className="short-row" key={word.word}>
            <div>
              <strong>{word.word}</strong>
              <small>{word.partOfSpeech}</small>
            </div>
            <p>{word.definition}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
export function MorePractice(
  props: DashboardProps & {
    saveStarter: () => void;
    unavailable: boolean;
    addSamples: () => void;
  },
) {
  return (
    <details className="lesson-tools" key={props.words.length ? 'saved' : 'new'}>
      <summary>
        More practice <ChevronDown />
      </summary>
      <div className="more-practice">
        {!props.words.length && (
          <section className="sample-option">
            <h2>Try one word</h2>
            <button className="link-btn" disabled={props.busy} onClick={props.saveStarter}>
              Save and practice lucid
            </button>
          </section>
        )}
        {!props.words.length && (
          <p className="starter-hint">
            Starting a session or choosing a practice mode adds five starter words to your wordbook.
          </p>
        )}
        <button
          className="btn"
          disabled={props.busy || props.unavailable}
          onClick={() => props.start('daily')}
        >
          <Play /> Start daily session
        </button>
        {!props.words.length && <StarterWords {...props} />}
      </div>
    </details>
  );
}
