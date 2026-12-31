import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLookupCandidates,
  detectAccent,
  fetchWordDetailed,
  getAudioUrl,
  getPhoneticText,
  isSafeHttpUrl,
  normalizeAudioUrl,
  playAudioInContext,
  stopAudioInContext,
  normalizeWiktionaryHtml,
  sanitizeWord,
} from '../src/services/wordService.ts';
import type { DictionaryEntry } from '../src/types/wordType.ts';

it('ignores stale playback callbacks after a second pronunciation starts', async (t) => {
  const clips: FakeAudio[] = [];
  class FakeAudio {
    onended: (() => void) | null = null;
    paused = false;
    constructor() {
      clips.push(this);
    }
    play() {
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
  Object.assign(globalThis, { Audio: FakeAudio });
  t.after(() => {
    stopAudioInContext();
    if (original) Object.defineProperty(globalThis, 'Audio', original);
    else Reflect.deleteProperty(globalThis, 'Audio');
  });

  const first = playAudioInContext('https://example.com/first.mp3');
  const ended = clips[0].onended!;
  const second = playAudioInContext('https://example.com/second.mp3');
  assert.deepEqual(await first, { success: false, error: 'interrupted' });
  assert.equal(clips[0].paused, true);
  ended();
  clips[1].onended!();
  assert.deepEqual(await second, { success: true });
});

it('propagates cancellation while fetching spelling suggestions', async (t) => {
  const controller = new AbortController();
  const reason = new DOMException('Cancelled by reader', 'AbortError');
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.includes('?sl=')) {
      controller.abort(reason);
      throw reason;
    }
    return Response.json([], { status: 404 });
  });
  await assert.rejects(fetchWordDetailed('xyz', controller.signal), (error) => error === reason);
});

describe('buildLookupCandidates', () => {
  it('preserves original casing first and appends lowercase', () => {
    const candidates = buildLookupCandidates('London');
    assert.equal(candidates[0], 'London');
    assert.ok(candidates.includes('london'));
  });

  it('stems -ied to -y', () => {
    assert.ok(buildLookupCandidates('studied').includes('study'));
    assert.ok(buildLookupCandidates('carried').includes('carry'));
  });

  it('stems -ier and -iest to -y', () => {
    assert.ok(buildLookupCandidates('happier').includes('happy'));
    assert.ok(buildLookupCandidates('happiest').includes('happy'));
    assert.ok(buildLookupCandidates('easier').includes('easy'));
  });

  it('stems -ves to -f and -fe', () => {
    const wolves = buildLookupCandidates('wolves');
    assert.ok(wolves.includes('wolf'));
    assert.ok(wolves.includes('wolve'));

    const knives = buildLookupCandidates('knives');
    assert.ok(knives.includes('knife'));
    assert.ok(knives.includes('knif'));
  });

  it('handles doubled consonants for -ing, -ed, -er, -est', () => {
    assert.ok(buildLookupCandidates('running').includes('run'));
    assert.ok(buildLookupCandidates('stopped').includes('stop'));
    assert.ok(buildLookupCandidates('bigger').includes('big'));
    assert.ok(buildLookupCandidates('biggest').includes('big'));
  });

  it('handles plurals and -es without mangling short or -ss/-us words', () => {
    assert.ok(buildLookupCandidates('cats').includes('cat'));
    assert.ok(buildLookupCandidates('cities').includes('city'));
    assert.ok(buildLookupCandidates('boxes').includes('box'));
    assert.deepEqual(buildLookupCandidates('go'), ['go']);
    assert.deepEqual(buildLookupCandidates('pass'), ['pass']);
    assert.deepEqual(buildLookupCandidates('focus'), ['focus']);
  });
});

describe('accent detection and phonetic/audio selection', () => {
  const sampleEntry: DictionaryEntry = {
    word: 'schedule',
    phonetic: '/ˈʃɛdjuːl/',
    phonetics: [
      {
        text: '/ˈʃɛdjuːl/',
        audio: 'https://api.dictionaryapi.dev/media/pronunciations/en/schedule-uk.mp3',
      },
      {
        text: '/ˈskɛdʒuːl/',
        audio: '//api.dictionaryapi.dev/media/pronunciations/en/schedule-us.mp3',
      },
      {
        text: '/ˈʃedjuːl/',
        audio: 'https://example.com/audio/schedule_au.mp3',
      },
    ],
    meanings: [],
  };

  it('detects US, UK, and AU accents from URL and text cues', () => {
    assert.equal(
      detectAccent({ audio: 'https://cdn.example.com/word-us.mp3' }),
      'us',
    );
    assert.equal(
      detectAccent({ audio: 'https://cdn.example.com/word-uk.mp3' }),
      'uk',
    );
    assert.equal(
      detectAccent({ audio: 'https://cdn.example.com/en-gb/word.mp3' }),
      'uk',
    );
    assert.equal(
      detectAccent({ audio: 'https://cdn.example.com/word_au.mp3' }),
      'au',
    );
    assert.equal(detectAccent({ text: 'UK /kɑː/' }), 'uk');
    assert.equal(detectAccent({ text: 'US /kɑɹ/' }), 'us');
    assert.equal(
      detectAccent({ audio: 'https://cdn.example.com/house.mp3' }),
      undefined,
    );
  });

  it('selects preferred accent audio and falls back cleanly', () => {
    assert.equal(
      getAudioUrl(sampleEntry, 'us'),
      'https://api.dictionaryapi.dev/media/pronunciations/en/schedule-us.mp3',
    );
    assert.equal(
      getAudioUrl(sampleEntry, 'uk'),
      'https://api.dictionaryapi.dev/media/pronunciations/en/schedule-uk.mp3',
    );
    assert.equal(
      getAudioUrl(sampleEntry, 'any'),
      'https://api.dictionaryapi.dev/media/pronunciations/en/schedule-uk.mp3',
    );
    assert.equal(
      getAudioUrl({ word: 'onlyuk', phonetics: [sampleEntry.phonetics[0]], meanings: [] }, 'us'),
      'https://api.dictionaryapi.dev/media/pronunciations/en/schedule-uk.mp3',
    );
  });

  it('selects preferred accent phonetic text and falls back cleanly', () => {
    assert.equal(getPhoneticText(sampleEntry, 'us'), '/ˈskɛdʒuːl/');
    assert.equal(getPhoneticText(sampleEntry, 'uk'), '/ˈʃɛdjuːl/');
    assert.equal(getPhoneticText(sampleEntry, 'any'), '/ˈʃɛdjuːl/');
    assert.equal(
      getPhoneticText({ word: 'plain', phonetic: '/pleɪn/', phonetics: [], meanings: [] }, 'us'),
      '/pleɪn/',
    );
  });
});

describe('normalizeWiktionaryHtml', () => {
  it('strips HTML tags, scripts/styles, and decodes entities without DOMParser', () => {
    const raw =
      '<span class="ib-brac">(</span><a href="/wiki/noun">noun</a><span class="ib-brac">)</span> ' +
      'A &quot;quick&quot; &amp; simple test &#39;example&#39; &mdash; value &#x27;ok&#x27;&nbsp;done.' +
      '<script>alert(1)</script><style>.x{color:red}</style>';
    const cleaned = normalizeWiktionaryHtml(raw);
    assert.equal(cleaned, '(noun) A "quick" & simple test \'example\' — value \'ok\' done.');
  });

  it('returns empty string for empty input', () => {
    assert.equal(normalizeWiktionaryHtml(''), '');
  });
});

describe('audio URL validation and word sanitization', () => {
  it('accepts https/http URLs and upgrades protocol-relative URLs', () => {
    assert.equal(isSafeHttpUrl('https://example.com/a.mp3'), true);
    assert.equal(isSafeHttpUrl('http://example.com/a.mp3'), true);
    assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
    assert.equal(isSafeHttpUrl('data:audio/mp3;base64,AAAA'), false);
    assert.equal(isSafeHttpUrl('not a url'), false);

    assert.equal(
      normalizeAudioUrl('//api.dictionaryapi.dev/media/test.mp3'),
      'https://api.dictionaryapi.dev/media/test.mp3',
    );
    assert.equal(normalizeAudioUrl('javascript:alert(1)'), null);
    assert.equal(normalizeAudioUrl('   '), null);
    assert.equal(normalizeAudioUrl(undefined), null);
  });

  it('sanitizes surrounding punctuation and possessives', () => {
    assert.equal(sanitizeWord("  \"Gloss's!\" "), 'Gloss');
  });
});
