import { canBuildSentence, getDueWords, MATCH_MIN, practiceKey, type SavedWord } from '@gloss/core';
import type { DashboardProps } from './MorePractice.tsx';
import type { useWordProgress } from './useWordProgress.ts';
import './games.css';

export type GameActions = { review: () => void; addSentence: () => void; match: () => void };

// Shown only on the covers, when no saved word is safe to print there.
const spare = (
  [
    ['margin', 'The space beside the text on a page.', 'She wrote her best ideas in the margin.'],
    ['shelf', 'A flat board that holds books.', 'He left the last shelf empty for later.'],
  ] as const
).map(
  ([word, definition, example]): SavedWord => ({
    word,
    definition,
    example,
    partOfSpeech: 'noun',
    phonetic: null,
    savedAt: 0,
  }),
);

const seconds = (ms: number) => (ms / 1000).toFixed(1) + ' s';

// The covers are set with the learner's own words. Words that are due, or are
// the answer to today's recall, never appear on them.
export function Games({
  review,
  addSentence,
  match,
  words,
  now,
  busy,
  start,
  activity,
  secret = new Set(),
}: GameActions &
  Pick<DashboardProps, 'words' | 'busy' | 'start'> & {
    now: number;
    activity: ReturnType<typeof useWordProgress>;
    secret?: Set<SavedWord>;
  }) {
  const cards = Math.min(10, getDueWords(words, now).length || words.length);
  const sentences = Math.min(8, words.filter(canBuildSentence).length);
  const open = words.filter((w) => !secret.has(w));
  const short = (item: SavedWord) => Array.from(item.word).length <= 11;
  const own = new Set(words.map((w) => practiceKey(w.word)));
  const others = spare.filter((w) => !own.has(practiceKey(w.word)));
  const shown = [...open.filter(short), ...others, ...spare];
  const sentence =
    [...open, ...others].find((w) => {
      const text = w.contextSentence || w.example;
      return text && canBuildSentence(w) && text.length < 70;
    }) ?? spare[0];
  const tokens = (sentence.contextSentence || sentence.example)!.split(/\s+/u).slice(0, 7);
  // A fixed jumble. Shuffling on every render would make the cover flicker.
  const jumble = [5, 3, 6, 2, 4].filter((i) => i < tokens.length);
  const tile = (i: number) => (
    <i key={i} data-key={practiceKey(tokens[i]).startsWith(practiceKey(sentence.word))}>
      {tokens[i]}
    </i>
  );
  const best = activity.records.match;
  const ready = words.length >= MATCH_MIN || !words.length;
  return (
    <section className="games" aria-label="Practice games">
      <h2>Play with your words</h2>
      <div className="covers">
        <button
          className="cover cover-builder"
          onClick={() => (!words.length || sentences ? start('builder') : addSentence())}
          disabled={busy}
        >
          <strong>Sentence builder</strong>
          <span className="cover-note">
            {!words.length
              ? 'Add 5 starters and build'
              : sentences
                ? sentences === 1
                  ? 'Rebuild a sentence you saved'
                  : 'Rebuild ' + sentences + ' of your sentences'
                : 'Add a sentence to play'}
          </span>
          <span className="cover-art" aria-hidden="true">
            <span className="tiles">{jumble.map(tile)}</span>
            <span className="tiles stick">{[0, 1].map(tile)}</span>
          </span>
        </button>
        <button className="cover cover-match" onClick={match} disabled={busy || !ready}>
          <strong>Match</strong>
          <span className="cover-note">
            {!words.length
              ? 'Add 5 starters and pair up'
              : !ready
                ? 'Save ' + MATCH_MIN + ' words to play'
                : best
                  ? 'Beat your best, ' + seconds(best.ms)
                  : 'Pair words with meanings, fast'}
          </span>
          <span className="cover-art pairs" aria-hidden="true">
            {shown.slice(0, 2).map((w) => (
              <span key={w.word}>
                <i>{w.word}</i>
                <i>{w.definition}</i>
              </span>
            ))}
          </span>
        </button>
        <button className="cover cover-cards" onClick={review} disabled={busy}>
          <strong>Flashcards</strong>
          <span className="cover-note">
            {cards
              ? 'Flip and rate ' + cards + (cards === 1 ? ' card' : ' cards')
              : 'Add 5 starters and flip'}
          </span>
          <span className="cover-art deck-art" aria-hidden="true">
            <i />
            <i />
            <i>{shown[1 % shown.length].word}</i>
          </span>
        </button>
        <button className="cover cover-typing" onClick={() => start('typing')} disabled={busy}>
          <strong>Typing recall</strong>
          <span className="cover-note">
            {words.length
              ? 'Type ' + Math.min(8, words.length) + ' from their meanings'
              : 'Add 5 starters and type'}
          </span>
          <span className="cover-art keys-art" aria-hidden="true">
            <span>{shown[0].definition}</span>
            <span>
              {Array.from(shown[0].word)
                .slice(0, 9)
                .map((letter, i) => (
                  <i key={i}>{i < 2 ? letter : ''}</i>
                ))}
            </span>
          </span>
        </button>
      </div>
    </section>
  );
}
