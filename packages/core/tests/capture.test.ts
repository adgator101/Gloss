import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanSourceUrl, entryToSavedWord, sourceLink, withMeaning } from '../src/index.ts';

test('source addresses keep a validated video and time and drop everything else', () => {
  const watch = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=private&si=tracker';
  assert.equal(cleanSourceUrl(watch, 272.9), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=272s');
  assert.equal(cleanSourceUrl(watch), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(
    cleanSourceUrl('https://youtu.be/dQw4w9WgXcQ?si=x', NaN),
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  );
  assert.equal(
    cleanSourceUrl('https://www.youtube.com/watch?v=<script>'),
    'https://www.youtube.com/watch',
  );
  assert.equal(
    cleanSourceUrl('https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ'),
    'https://youtube.com.evil.test/watch',
  );
  assert.equal(cleanSourceUrl('https://news.test/a?token=1#b', 30), 'https://news.test/a');
  assert.equal(cleanSourceUrl('https://user:pass@news.test/a'), undefined);
  assert.equal(cleanSourceUrl('javascript:alert(1)'), undefined);
});

test('a saved word reopens at its sentence or its moment in a video', () => {
  assert.deepEqual(
    sourceLink({
      sourceUrl: 'https://news.test/a',
      contextSentence: 'A well-known, lucid note.',
    }),
    {
      href: 'https://news.test/a#:~:text=A%20well%2Dknown%2C%20lucid%20note.',
      time: undefined,
    },
  );
  assert.deepEqual(
    sourceLink({ sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=272s' }),
    {
      href: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=272s',
      time: '4:32',
    },
  );
  assert.equal(sourceLink({ sourceUrl: undefined }), undefined);
});

test('the chosen meaning is the one that gets saved', () => {
  const entry = {
    word: 'bat',
    phonetics: [],
    meanings: [
      {
        partOfSpeech: 'noun',
        synonyms: [],
        antonyms: [],
        definitions: [
          { definition: 'A flying mammal.', synonyms: [], antonyms: [] },
          { definition: 'A club.', synonyms: [], antonyms: [], example: 'He swung the bat.' },
        ],
      },
      {
        partOfSpeech: 'verb',
        synonyms: [],
        antonyms: [],
        definitions: [{ definition: 'To hit.', synonyms: [], antonyms: [] }],
      },
    ],
  };
  assert.equal(entryToSavedWord(withMeaning(entry, 0, 1)).definition, 'A club.');
  assert.equal(entryToSavedWord(withMeaning(entry, 1, 0)).partOfSpeech, 'verb');
  assert.equal(withMeaning(entry, 5, 0), entry);
  assert.equal(entry.meanings[0].definitions[0].definition, 'A flying mammal.');
});
