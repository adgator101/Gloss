import { BookMarked, ChevronDown, Play, Plus } from 'lucide-react';
import {
  computeWordStats,
  learningProgress,
  practiceKey,
  studyDay,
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
const dailyWords = [
  [
    'serene',
    'adjective',
    'Calm, peaceful and untroubled.',
    'The lake was serene in the early light.',
  ],
  [
    'kindle',
    'verb',
    'To spark an interest or a feeling.',
    'One book can kindle a love of reading.',
  ],
  [
    'respite',
    'noun',
    'A short rest from something difficult.',
    'The quiet room offered a welcome respite.',
  ],
  [
    'vivid',
    'adjective',
    'So clear and detailed that it feels real.',
    'She has a vivid memory of the trip.',
  ],
  ['savor', 'verb', 'To enjoy something slowly and fully.', 'We sat outside to savor the evening.'],
  [
    'glimmer',
    'noun',
    'A faint, unsteady light or a small sign of hope.',
    'A glimmer of sunlight broke through the clouds.',
  ],
  [
    'nimble',
    'adjective',
    'Quick and light in movement or thought.',
    'The nimble fox leapt over the stream.',
  ],
  ['meander', 'verb', 'To follow a winding route.', 'The paths meander through the woods.'],
  ['solace', 'noun', 'Comfort in a time of sadness or worry.', 'She found solace in music.'],
  ['mellow', 'adjective', 'Pleasantly soft, warm or relaxed.', 'A mellow glow filled the room.'],
  ['ponder', 'verb', 'To think about something carefully.', 'He paused to ponder the question.'],
  ['haven', 'noun', 'A safe or peaceful place.', 'The garden became a haven for birds.'],
  [
    'radiant',
    'adjective',
    'Shining brightly or showing great joy.',
    'Her radiant smile put us at ease.',
  ],
  [
    'unravel',
    'verb',
    'To work out the meaning of something complicated.',
    'They began to unravel the mystery.',
  ],
];

function DailyWord({
  words,
  now,
  add,
  edit,
  busy,
}: {
  words: SavedWord[];
  now: number;
  add: (word: SavedWord) => void;
  edit: (word: SavedWord) => void;
  busy: boolean;
}) {
  const index = Math.floor(Date.parse(studyDay(now)) / 86_400_000) % dailyWords.length;
  const [word, partOfSpeech, definition, example] = dailyWords[index];

  const existing = words.find((w) => practiceKey(w.word) === word);
  return (
    <section className="daily-word">
      <h2>Word of the day</h2>
      <h3>{word}</h3>
      <em>{partOfSpeech}</em>
      <p>{definition}</p>
      <button
        className="link-btn"
        disabled={busy}
        onClick={() =>
          existing
            ? edit(existing)
            : add({ word, partOfSpeech, definition, example, phonetic: null, savedAt: Date.now() })
        }
      >
        {existing ? (
          <>
            <BookMarked /> In wordbook
          </>
        ) : (
          <>
            <Plus /> Add to wordbook
          </>
        )}
      </button>
    </section>
  );
}

export function MorePractice(
  props: DashboardProps & {
    saveStarter: () => void;
    unavailable: boolean;
    edit: (item: SavedWord) => void;
    addSamples: () => void;
    add: (item: SavedWord) => void;
    now: number;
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
        <DailyWord {...props} />
      </div>
    </details>
  );
}
