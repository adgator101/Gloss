// A single short difference is easy to compare visually. Avoid suggesting
// edits between unrelated words, or splitting an accent off its letter.
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

function letters(value: string) {
  return Array.from(
    segmenter.segment(value.normalize('NFC').trim().replace(/\s+/gu, ' ')),
    ({ segment }) => segment,
  );
}

export function spellingChange(typed: string, expected: string) {
  if (!typed || typed.length > 200 || expected.length > 200) return;
  const a = letters(typed),
    b = letters(expected);
  const normal = (s: string) => s.toLowerCase().replaceAll('’', "'");
  const shorter = Math.min(a.length, b.length);
  let start = 0,
    end = 0;
  while (start < shorter && normal(a[start]) === normal(b[start])) start++;
  while (start + end < shorter && normal(a[a.length - 1 - end]) === normal(b[b.length - 1 - end]))
    end++;
  const shared = start + end;
  const difference = Math.max(a.length, b.length) - shared;
  if (!difference || difference > 3 || shared < Math.max(2, difference)) return;
  const parts = (word: string[]) => ({
    before: word.slice(0, start).join(''),
    change: word.slice(start, word.length - end).join(''),
    after: word.slice(word.length - end).join(''),
  });
  return { typed: parts(a), expected: parts(b) };
}
