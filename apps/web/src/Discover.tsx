import { Check, Plus } from 'lucide-react';
import { practiceKey, sourceLink, studyDay, type SavedWord } from '@gloss/core';
import { clothFor, isDue } from './books.ts';
import { Sentence } from './Focus.tsx';
import { Speak } from './Speak.tsx';

const suggestions = [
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
  ['amble', 'verb', 'To walk at a slow, relaxed pace.', 'We amble along the river every Sunday.'],
  [
    'candor',
    'noun',
    'The quality of being open and honest.',
    'She answered with surprising candor.',
  ],
  ['brevity', 'noun', 'The quality of using few words.', 'Brevity is rare in long meetings.'],
  ['laconic', 'adjective', 'Using very few words.', 'His laconic reply ended the argument.'],
  [
    'furtive',
    'adjective',
    'Done quietly to avoid being noticed.',
    'He cast a furtive glance at the clock.',
  ],
  [
    'petrichor',
    'noun',
    'The smell of rain on dry ground.',
    'Petrichor rose from the street after the storm.',
  ],
  [
    'gregarious',
    'adjective',
    'Enjoying the company of other people.',
    'Our gregarious neighbour knows everyone.',
  ],
  ['mollify', 'verb', 'To make someone feel less angry.', 'An apology did little to mollify them.'],
  ['dearth', 'noun', 'A lack of something.', 'There is a dearth of quiet cafés here.'],
  [
    'ephemeral',
    'adjective',
    'Lasting for a very short time.',
    'The ephemeral bloom was gone by noon.',
  ],
  ['cajole', 'verb', 'To persuade someone by being nice to them.', 'You cannot cajole a cat.'],
  ['whimsy', 'noun', 'Playful or unusual humour.', 'The garden is full of whimsy.'],
  [
    'wistful',
    'adjective',
    'Sad and thoughtful about something past.',
    'He gave the empty stage a wistful look.',
  ],
  ['vacillate', 'verb', 'To keep changing your mind.', 'I vacillate between tea and coffee.'],
  [
    'harbinger',
    'noun',
    'A sign that something will happen.',
    'The swallow is a harbinger of spring.',
  ],
  ['ubiquitous', 'adjective', 'Seeming to be everywhere.', 'Scooters are ubiquitous downtown.'],
  ['zeal', 'noun', 'Great energy and enthusiasm.', 'She edits with real zeal.'],
  ['seldom', 'adverb', 'Not often.', 'We seldom see owls this close.'],
];

const dayNumber = (now: number) => Math.floor(Date.parse(studyDay(now)) / 86_400_000);

// Three words a day, the same all day, and never one the learner had yesterday.
export function Discover({
  words,
  now,
  add,
  busy,
}: {
  words: SavedWord[];
  now: number;
  add: (word: SavedWord) => void;
  busy: boolean;
}) {
  const saved = new Set(words.map((w) => practiceKey(w.word)));
  const first = (dayNumber(now) * 3) % suggestions.length;
  const today = [0, 1, 2].map((i) => suggestions[(first + i) % suggestions.length]);
  return (
    <section className="card discover">
      <h2>Discover today</h2>
      <ul>
        {today.map(([word, partOfSpeech, definition, example]) => (
          <li key={word} data-cloth={clothFor({ partOfSpeech })}>
            <div>
              <strong>{word}</strong> <em>{partOfSpeech}</em>
              <p>{definition}</p>
            </div>
            {saved.has(word) ? (
              <span className="discover-saved">
                <Check aria-hidden="true" />
                <span className="sr-only">{word} is in your wordbook</span>
              </span>
            ) : (
              <button
                aria-label={'Add ' + word}
                title={'Add ' + word}
                disabled={busy}
                onClick={() =>
                  add({
                    word,
                    partOfSpeech,
                    definition,
                    example,
                    phonetic: null,
                    savedAt: Date.now(),
                  })
                }
              >
                <Plus aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

// One of the learner's own words, back in the sentence where they met it.
export function Spotlight({
  words,
  now,
  onOpen,
}: {
  words: SavedWord[];
  now: number;
  onOpen: (word: SavedWord) => void;
}) {
  // Reading a due word here would spoil its review.
  const known = words
    .filter((w) => !isDue(w, now) && (w.contextSentence || w.example))
    .sort((a, b) => a.savedAt - b.savedAt || a.word.localeCompare(b.word));
  if (!known.length) return null;
  const item = known[dayNumber(now) % known.length];
  const source = sourceLink(item);
  return (
    <section className="card spotlight" data-cloth={clothFor(item)} aria-label="A word to revisit">
      <p className="spotlight-label">From your books</p>
      <div>
        <h2>{item.word}</h2>
        <Speak text={item.word} label="Hear pronunciation" />
      </div>
      <Sentence word={item.word} text={(item.contextSentence || item.example)!} />
      <p>
        {source ? (
          <a href={source.href} target="_blank" rel="noopener noreferrer">
            {source.time ? 'Watch at ' + source.time : item.sourceTitle || 'Open the page'}
          </a>
        ) : (
          item.definition
        )}
      </p>
      <button className="link-btn" onClick={() => onOpen(item)}>
        See this word
      </button>
    </section>
  );
}
