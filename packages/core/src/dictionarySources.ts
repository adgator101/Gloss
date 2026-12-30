import * as z from 'zod/mini';
import {
  detectAccent,
  isSafeHttpUrl,
  normalizeAudioUrl,
  normalizeWiktionaryHtml,
} from './dictionary.ts';
import type { APIErrorResponse, DictionaryEntry, DictionarySource, Meaning } from './wordType.ts';

export const MAX_SUGGESTIONS = 5;
const DATAMUSE_POS_MAP: Record<string, string> = {
  n: 'noun',
  v: 'verb',
  adj: 'adjective',
  adv: 'adverb',
  u: 'other',
};

function tagEntry(
  entry: DictionaryEntry,
  source: DictionarySource,
  fetchedAt: number,
): DictionaryEntry {
  const phonetics = Array.isArray(entry.phonetics)
    ? entry.phonetics.map((p) => {
        const accent = detectAccent(p);
        const normalizedUrl = normalizeAudioUrl(p.audio);
        return {
          ...p,
          audio: normalizedUrl ?? undefined,
          ...(accent ? { accent } : {}),
        };
      })
    : [];

  return {
    ...entry,
    phonetics,
    source,
    fetchedAt,
  };
}

const optText = z.optional(z.string());
const list = z._default(z.array(z.string()), []);
const license = z.optional(z.object({ name: z.string(), url: z.string() }));
const freeEntries = z.array(
  z.object({
    word: z.string().check(z.minLength(1)),
    phonetic: optText,
    phonetics: z._default(
      z.array(z.object({ text: optText, audio: optText, sourceUrl: optText, license })),
      [],
    ),
    meanings: z.array(
      z.object({
        partOfSpeech: z.string(),
        definitions: z.array(
          z.object({ definition: z.string(), example: optText, synonyms: list, antonyms: list }),
        ),
        synonyms: list,
        antonyms: list,
      }),
    ),
    license,
    sourceUrls: z.optional(z.array(z.string())),
    origin: optText,
    etymology: optText,
  }),
);
const freeError = z.object({ title: z.string(), message: z.string(), resolution: optText });

export function normalizeFreeDictionary(
  word: string,
  raw: unknown,
):
  | { status: 'found'; entries: DictionaryEntry[] }
  | { status: 'not_found'; error: APIErrorResponse } {
  if (Array.isArray(raw) && raw.length) {
    const now = Date.now();
    const entries = freeEntries.parse(raw).map((entry) =>
      tagEntry(
        {
          ...entry,
          sourceUrls: entry.sourceUrls?.filter(isSafeHttpUrl),
        },
        'free-dictionary',
        now,
      ),
    );
    return { status: 'found', entries };
  }
  const error = Array.isArray(raw)
    ? { title: 'No Definitions Found', message: `We couldn't find a definition for "${word}".` }
    : freeError.parse(raw);
  return { status: 'not_found', error: { ...error, queriedWord: word } };
}

const wiktionary = z.object({
  en: z.optional(
    z.array(
      z.object({
        partOfSpeech: optText,
        definitions: z.optional(
          z.array(
            z.object({
              definition: optText,
              examples: z.optional(z.array(z.string())),
              parsedExamples: z.optional(z.array(z.object({ example: optText }))),
            }),
          ),
        ),
      }),
    ),
  ),
});

export function normalizeWiktionary(word: string, raw: unknown): DictionaryEntry[] | null {
  const sections = wiktionary.parse(raw).en ?? [];
  if (sections.length === 0) {
    return null;
  }

  const meanings: Meaning[] = [];
  for (const section of sections) {
    const partOfSpeech = (section.partOfSpeech ?? 'other').trim().toLowerCase() || 'other';
    const definitions = (section.definitions ?? [])
      .map((def) => {
        const cleanDef = normalizeWiktionaryHtml(def.definition ?? '');
        if (!cleanDef) return null;
        const parsedExample = def.parsedExamples?.find((ex) => ex.example)?.example;
        const rawExample = parsedExample ?? def.examples?.[0];
        const cleanExample = rawExample ? normalizeWiktionaryHtml(rawExample) : undefined;
        return {
          definition: cleanDef,
          synonyms: [],
          antonyms: [],
          ...(cleanExample ? { example: cleanExample } : {}),
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .slice(0, 6);

    if (definitions.length > 0) {
      meanings.push({
        partOfSpeech,
        definitions,
        synonyms: [],
        antonyms: [],
      });
    }
  }

  if (meanings.length === 0) {
    return null;
  }

  const now = Date.now();
  return [
    tagEntry(
      {
        word,
        phonetics: [],
        meanings,
        sourceUrls: [`https://en.wiktionary.org/wiki/${encodeURIComponent(word)}`],
      },
      'wiktionary',
      now,
    ),
  ];
}

const datamuse = z.array(z.object({ word: z.string(), defs: z.optional(z.array(z.string())) }));
type DatamuseWord = z.infer<typeof datamuse>[number];

export function normalizeDatamuse(
  word: string,
  raw: unknown,
): { entries: DictionaryEntry[] | null; suggestions: string[] } {
  const data = datamuse.parse(raw);
  const lowerWord = word.toLowerCase();
  const suggestions: string[] = [];
  let exactMatch: DatamuseWord | undefined;

  for (const item of data) {
    if (!item.word.trim()) continue;
    if (item.word.toLowerCase() === lowerWord) {
      if (!exactMatch && Array.isArray(item.defs) && item.defs.length > 0) {
        exactMatch = item;
      }
    } else if (!suggestions.some((s) => s.toLowerCase() === item.word.toLowerCase())) {
      suggestions.push(item.word);
    }
  }

  if (exactMatch && Array.isArray(exactMatch.defs) && exactMatch.defs.length > 0) {
    const grouped = new Map<string, Meaning>();
    for (const rawDef of exactMatch.defs) {
      const tabIdx = rawDef.indexOf('\t');
      const posCode = tabIdx > 0 ? rawDef.slice(0, tabIdx).trim().toLowerCase() : 'u';
      const defText = (tabIdx > 0 ? rawDef.slice(tabIdx + 1) : rawDef).trim();
      if (!defText) continue;
      const pos = Object.hasOwn(DATAMUSE_POS_MAP, posCode) ? DATAMUSE_POS_MAP[posCode] : 'other';
      let meaning = grouped.get(pos);
      if (!meaning) {
        meaning = { partOfSpeech: pos, definitions: [], synonyms: [], antonyms: [] };
        grouped.set(pos, meaning);
      }
      if (meaning.definitions.length < 6) {
        meaning.definitions.push({
          definition: defText,
          synonyms: [],
          antonyms: [],
        });
      }
    }

    if (grouped.size > 0) {
      const now = Date.now();
      return {
        entries: [
          tagEntry(
            {
              word: exactMatch.word || word,
              phonetics: [],
              meanings: Array.from(grouped.values()),
            },
            'datamuse',
            now,
          ),
        ],
        suggestions: suggestions.slice(0, MAX_SUGGESTIONS),
      };
    }
  }

  return { entries: null, suggestions: suggestions.slice(0, MAX_SUGGESTIONS) };
}
