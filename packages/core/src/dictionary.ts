import type {
  AccentPreference,
  AccentTag,
  DictionaryEntry,
  DictionaryResponse,
  Phonetic,
  SavedWord,
} from './wordType.ts';

export const MAX_WORD_LENGTH = 60;
// Long enough for “the best of both worlds”.
export const MAX_PHRASE_WORDS = 6;

export interface SaveWordMeta {
  contextSentence?: string;
  sourceUrl?: string;
  sourceTitle?: string;
  // Playback position when the word came from a video.
  mediaTime?: number;
  notes?: string;
  tags?: string[];
  accent?: AccentTag;
  preferredAccent?: AccentPreference;
  audioUrl?: string;
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
};

/* ─── Sanitization, URL & Accent helpers ─── */

export function sanitizeWord(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .replace(/['’]s$/iu, '');
}

export function isLookupCandidate(raw: string): boolean {
  const cleaned = sanitizeWord(raw);
  if (!cleaned || cleaned.length > MAX_WORD_LENGTH) return false;
  const words = cleaned.split(' ');
  return words.length <= MAX_PHRASE_WORDS && /\p{L}/u.test(cleaned);
}

export function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeAudioUrl(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  return isSafeHttpUrl(normalized) ? normalized : null;
}

export function detectAccent(phonetic: Phonetic | undefined | null): AccentTag | undefined {
  if (!phonetic) return undefined;
  if (phonetic.accent) return phonetic.accent;

  const url = (phonetic.audio ?? '').toLowerCase();
  const sourceUrl = (phonetic.sourceUrl ?? '').toLowerCase();
  const text = (phonetic.text ?? '').toLowerCase();
  const combinedUrl = `${url} ${sourceUrl}`;

  if (
    /(?:^|[-_/.])us(?:[-_/.]|$)|en[-_]us|american|\bame\b/.test(combinedUrl) ||
    /\b(?:us|ame|ga|general american)\b/.test(text)
  ) {
    return 'us';
  }

  if (
    /(?:^|[-_/.])(?:uk|gb)(?:[-_/.]|$)|en[-_]gb|british|\bbre\b|\brp\b/.test(combinedUrl) ||
    /\b(?:uk|gb|bre|rp|received pronunciation)\b/.test(text)
  ) {
    return 'uk';
  }

  if (
    /(?:^|[-_/.])au(?:[-_/.]|$)|en[-_]au|australian|\baue\b/.test(combinedUrl) ||
    /\b(?:au|aue|australian)\b/.test(text)
  ) {
    return 'au';
  }

  return undefined;
}

function getNormalizedPhonetics(entry: DictionaryEntry | undefined): Phonetic[] {
  return Array.isArray(entry?.phonetics) ? entry.phonetics : [];
}

export function getAudioUrl(
  entry: DictionaryEntry | undefined,
  preferred: AccentPreference = 'any',
): string | null {
  const candidates = getNormalizedPhonetics(entry)
    .map((p) => ({
      url: normalizeAudioUrl(p.audio),
      accent: detectAccent(p),
    }))
    .filter((item): item is { url: string; accent: AccentTag | undefined } => Boolean(item.url));

  if (candidates.length === 0) return null;

  if (preferred !== 'any') {
    const matched = candidates.find((item) => item.accent === preferred);
    if (matched) return matched.url;
  }

  return candidates[0].url;
}

export function getPhoneticText(
  entry: DictionaryEntry | undefined,
  preferred: AccentPreference = 'any',
): string | null {
  if (!entry) return null;

  const phonetics = getNormalizedPhonetics(entry).filter(
    (p): p is Phonetic & { text: string } => typeof p.text === 'string' && p.text.trim().length > 0,
  );

  if (preferred !== 'any') {
    const matched = phonetics.find((p) => detectAccent(p) === preferred);
    if (matched) return matched.text.trim();
  }

  const direct = entry.phonetic?.trim();
  if (direct) return direct;
  return phonetics[0]?.text.trim() || null;
}

/* ─── Stemming & Wiktionary HTML normalization ─── */

function hasDoubledFinalConsonant(stem: string): boolean {
  if (stem.length < 3) return false;
  const last = stem[stem.length - 1];
  const prev = stem[stem.length - 2];
  return last === prev && /[bcdfgklmnpqrstvwxz]/.test(last);
}

/**
 * Generate a small set of fallback lookup candidates for common English inflections
 * (e.g. "studied" -> "study", "happier" -> "happy", "wolves" -> "wolf", "running" -> "run").
 */
export function buildLookupCandidates(word: string): string[] {
  const cleaned = word.trim();
  const lower = cleaned.toLowerCase();
  const candidates: string[] = [];

  const push = (val: string) => {
    const v = val.trim();
    if (v && !candidates.includes(v)) {
      candidates.push(v);
    }
  };

  push(cleaned);
  if (cleaned !== lower) push(lower);

  // Only attempt stemming for single words.
  if (!lower.includes(' ') && lower.length > 3) {
    // -ied -> -y (studied -> study, carried -> carry)
    if (lower.endsWith('ied') && lower.length > 4) {
      push(`${lower.slice(0, -3)}y`);
    }

    // -ier -> -y (happier -> happy, easier -> easy)
    if (lower.endsWith('ier') && lower.length > 4) {
      push(`${lower.slice(0, -3)}y`);
    }

    // -iest -> -y (happiest -> happy, easiest -> easy)
    if (lower.endsWith('iest') && lower.length > 5) {
      push(`${lower.slice(0, -4)}y`);
    }

    // -ies -> -y (cities -> city, studies -> study)
    if (lower.endsWith('ies') && lower.length > 4) {
      push(`${lower.slice(0, -3)}y`);
    } else if (lower.endsWith('ves') && lower.length > 4) {
      // -ves -> -f / -fe / -ve (wolves -> wolf, knives -> knife, solves -> solve)
      const stem = lower.slice(0, -3);
      push(`${stem}f`);
      push(`${stem}fe`);
      push(lower.slice(0, -1));
    } else if (lower.endsWith('es') && lower.length > 4) {
      push(lower.slice(0, -2));
      push(lower.slice(0, -1));
    } else if (
      lower.endsWith('s') &&
      !lower.endsWith('ss') &&
      !lower.endsWith('us') &&
      !lower.endsWith('is')
    ) {
      push(lower.slice(0, -1));
    }

    // -ing (running -> run, making -> make, playing -> play)
    if (lower.endsWith('ing') && lower.length > 5) {
      const stem = lower.slice(0, -3);
      if (hasDoubledFinalConsonant(stem)) {
        push(stem.slice(0, -1));
      }
      push(stem);
      push(`${stem}e`);
    } else if (lower.endsWith('ed') && lower.length > 4) {
      // -ed (stopped -> stop, baked -> bake, explained -> explain)
      const stem = lower.slice(0, -2);
      if (hasDoubledFinalConsonant(stem)) {
        push(stem.slice(0, -1));
      }
      push(stem);
      push(`${stem}e`);
    } else if (lower.endsWith('est') && lower.length > 5) {
      // -est (biggest -> big, fastest -> fast, nicest -> nice)
      const stem = lower.slice(0, -3);
      if (hasDoubledFinalConsonant(stem)) {
        push(stem.slice(0, -1));
      }
      push(stem);
      push(`${stem}e`);
    } else if (lower.endsWith('er') && lower.length > 4) {
      // -er (bigger -> big, faster -> fast, nicer -> nice)
      const stem = lower.slice(0, -2);
      if (hasDoubledFinalConsonant(stem)) {
        push(stem.slice(0, -1));
      }
      push(stem);
      push(`${stem}e`);
    } else if (lower.endsWith('ly') && lower.length > 4) {
      // -ly (happily -> happy, quickly -> quick)
      const stem = lower.slice(0, -2);
      if (stem.endsWith('i') && stem.length > 2) {
        push(`${stem.slice(0, -1)}y`);
      }
      push(stem);
    }
  }

  return candidates.slice(0, 6);
}

/**
 * Strip HTML tags and decode basic entities without DOMParser so this helper
 * works cleanly in MV3 service workers, browsers, and Node tests.
 */
export function normalizeWiktionaryHtml(html: string): string {
  if (!html) return '';

  const withoutBlocks = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');

  const stripped = withoutBlocks.replace(/<[^>]*>/g, '');

  const decoded = stripped.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (match, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower.startsWith('#x')) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    if (lower.startsWith('#')) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    return NAMED_HTML_ENTITIES[lower] ?? match;
  });

  return decoded.replace(/\s+/g, ' ').trim();
}

// Wiktionary answers “broke the ice” with “simple past of break the ice”. That
// is a pointer, not a meaning, so return the phrase it points to.
export function baseForm(entries: DictionaryEntry[]): string | undefined {
  const texts = entries.flatMap((e) =>
    e.meanings.flatMap((m) => m.definitions.map((d) => d.definition)),
  );
  const found = texts.map(
    (text) =>
      /\b(?:past|participle|tense|gerund|indicative|singular|plural|comparative|superlative|(?:alternative|inflected) (?:form|spelling)) of ([\p{L}\p{N}'’ -]+?)[.:;]?$/iu.exec(
        text,
      )?.[1],
  );
  return found.length && found.every((base) => base === found[0]) ? found[0] : undefined;
}

// Put the meaning the reader chose first. Every save path uses the first one.
export function withMeaning(entry: DictionaryEntry, meaning: number, definition: number) {
  const chosen = entry.meanings[meaning];
  const first = chosen?.definitions[definition];
  if (!first) return entry;
  return {
    ...entry,
    meanings: [
      { ...chosen, definitions: [first, ...chosen.definitions.filter((d) => d !== first)] },
      ...entry.meanings.filter((m) => m !== chosen),
    ],
  };
}

function videoId(url: URL) {
  const host = url.hostname.replace(/^(www|m)\./, '');
  const id =
    host === 'youtu.be'
      ? url.pathname.slice(1)
      : host === 'youtube.com' && url.pathname === '/watch'
        ? url.searchParams.get('v')
        : null;
  return id && /^[\w-]{11}$/.test(id) ? id : undefined;
}

// Drop everything a page puts after its path, because it may identify the
// reader. A YouTube address is rebuilt from its validated video and time.
export function cleanSourceUrl(raw: string | undefined, seconds?: number) {
  if (!raw || raw.length > 2048 || !isSafeHttpUrl(raw)) return undefined;
  const url = new URL(raw);
  if (url.username || url.password) return undefined;
  const video = videoId(url);
  if (video) {
    const time =
      Number.isFinite(seconds) && seconds! >= 1 ? '&t=' + Math.floor(seconds!) + 's' : '';
    return 'https://www.youtube.com/watch?v=' + video + time;
  }
  url.search = '';
  url.hash = '';
  return url.href;
}

// Reopen a word where it was found. Browsers scroll to and highlight the saved
// sentence when it is still on the page, and open the page normally if not.
export function sourceLink(item: Pick<SavedWord, 'sourceUrl' | 'contextSentence'>) {
  if (!item.sourceUrl || !isSafeHttpUrl(item.sourceUrl)) return undefined;
  const url = new URL(item.sourceUrl);
  if (videoId(url)) {
    const total = Number.parseInt(url.searchParams.get('t') ?? '', 10);
    const time = total
      ? Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0')
      : undefined;
    return { href: url.href, time };
  }
  const sentence = item.contextSentence?.replace(/^…|…$/g, '').trim();
  if (sentence && sentence.length <= 300 && !url.hash)
    // A bare hyphen or comma has a meaning of its own in a text fragment.
    url.hash = ':~:text=' + encodeURIComponent(sentence).replaceAll('-', '%2D');
  return { href: url.href, time: undefined };
}

export function entryToSavedWord(entry: DictionaryEntry, meta?: SaveWordMeta): SavedWord {
  const primaryMeaning = entry.meanings?.[0];
  const primaryDef = primaryMeaning?.definitions?.[0];
  const now = Date.now();
  const audioUrl = meta?.audioUrl ?? getAudioUrl(entry, meta?.preferredAccent) ?? undefined;
  const matchedPhonetic = entry.phonetics?.find((p) =>
    audioUrl ? normalizeAudioUrl(p.audio) === audioUrl : detectAccent(p),
  );
  const accent = meta?.accent ?? (matchedPhonetic ? detectAccent(matchedPhonetic) : undefined);

  return {
    word: entry.word,
    phonetic: getPhoneticText(entry, meta?.preferredAccent),
    partOfSpeech: primaryMeaning?.partOfSpeech ?? '',
    definition: primaryDef?.definition ?? '',
    ...(primaryDef?.example ? { example: primaryDef.example } : {}),
    savedAt: now,
    updatedAt: now,
    ...(meta?.contextSentence ? { contextSentence: meta.contextSentence } : {}),
    ...(meta?.sourceUrl ? { sourceUrl: meta.sourceUrl } : {}),
    ...(meta?.sourceTitle ? { sourceTitle: meta.sourceTitle } : {}),
    ...(meta?.notes ? { notes: meta.notes } : {}),
    ...(meta?.tags?.length
      ? { tags: Array.from(new Set(meta.tags.map((t) => t.trim()).filter(Boolean))) }
      : {}),
    ...(accent ? { accent } : {}),
    ...(audioUrl && isSafeHttpUrl(audioUrl) ? { audioUrl } : {}),
  };
}

// Keep the cache neutral. Apply the preference to each caller's result, including cache hits.
export function preferAccent(
  data: DictionaryResponse,
  accent: AccentPreference = 'any',
): DictionaryResponse {
  if (accent === 'any' || !Array.isArray(data)) return data;
  return data.map((entry) => {
    const phonetic = getPhoneticText(entry, accent);
    const phonetics = getNormalizedPhonetics(entry).toSorted(
      (a, b) => Number(detectAccent(b) === accent) - Number(detectAccent(a) === accent),
    );
    return { ...entry, phonetics, ...(phonetic ? { phonetic } : {}) };
  });
}
