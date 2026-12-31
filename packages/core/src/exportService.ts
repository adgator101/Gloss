import { savedWordSchema } from './schema.ts';
import type { ExportFormat, ExtensionSettings, SavedWord } from './wordType.ts';

const CSV_HEADERS = [
  'Word',
  'Phonetic',
  'Part of Speech',
  'Definition',
  'Example',
  'Context',
  'Tags',
  'Notes',
  'Source URL',
  'Saved At',
] as const;

const FORMULA_TRIGGER_RAW = /^[=+\-@\t\r]/;
const FORMULA_TRIGGER_TRIMMED = /^[=+\-@]/;
function needsFormulaGuard(value: string): boolean {
  return FORMULA_TRIGGER_RAW.test(value) || FORMULA_TRIGGER_TRIMMED.test(value.trimStart());
}

function isActiveWord(word: SavedWord): boolean {
  return word.deletedAt == null;
}

/**
 * Neutralize spreadsheet formula injection (CSV/TSV) by prefixing a single quote
 * when the raw value or its left-trimmed form starts with a formula trigger.
 */
export function neutralizeCsvCell(value: string): string {
  return needsFormulaGuard(value) ? `'${value}` : value;
}

// Escape literal apostrophes before formula-like text so our importer can
// remove exactly one guard, even for values that already had a guard.
function hasGuardPrefix(value: string): boolean {
  return value.startsWith("'") && needsFormulaGuard(value.replace(/^'+/, ''));
}

function stripFormulaGuard(value: string): string {
  return hasGuardPrefix(value) ? value.slice(1) : value;
}

function quoteCsvCell(value: string): string {
  const safe = hasGuardPrefix(value) ? `'${value}` : neutralizeCsvCell(value);
  return `"${safe.replace(/"/g, '""')}"`;
}

function sanitizeTsvCell(value: string): string {
  const collapsed = value.replace(/[\t\r\n]+/g, ' ').trim();
  return neutralizeCsvCell(collapsed);
}

function formatIsoTimestamp(timestamp: number | undefined): string {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) {
    return '';
  }
  return new Date(timestamp).toISOString();
}

export function formatSavedWordsCsv(words: SavedWord[]): string {
  const active = words.filter(isActiveWord);
  const header = CSV_HEADERS.map(quoteCsvCell).join(',');
  const rows = active.map((item) =>
    [
      item.word,
      item.phonetic ?? '',
      item.partOfSpeech ?? '',
      item.definition,
      item.example ?? '',
      item.contextSentence ?? '',
      (item.tags ?? []).filter(Boolean).join('; '),
      item.notes ?? '',
      item.sourceUrl ?? '',
      formatIsoTimestamp(item.savedAt),
    ]
      .map(quoteCsvCell)
      .join(','),
  );
  return [header, ...rows].join('\n');
}

export function formatSavedWordsAnkiTsv(words: SavedWord[]): string {
  const active = words.filter(isActiveWord);
  return active
    .map((item) => {
      const frontParts = [item.word.trim()];
      if (item.phonetic?.trim()) {
        frontParts.push(`[${item.phonetic.trim()}]`);
      }
      const front = sanitizeTsvCell(frontParts.join(' '));

      const backParts: string[] = [];
      const posPrefix = item.partOfSpeech?.trim() ? `(${item.partOfSpeech.trim()}) ` : '';
      backParts.push(`${posPrefix}${item.definition.trim()}`);
      if (item.example?.trim()) {
        backParts.push(`Example: ${item.example.trim()}`);
      }
      if (item.contextSentence?.trim()) {
        backParts.push(`Context: ${item.contextSentence.trim()}`);
      }
      if (item.notes?.trim()) {
        backParts.push(`Notes: ${item.notes.trim()}`);
      }
      const back = sanitizeTsvCell(backParts.join(' | '));

      const tags = (item.tags ?? [])
        .map((tag) => tag.trim().replace(/[\s\t\r\n]+/g, '_'))
        .filter(Boolean)
        .join(' ');
      const safeTags = sanitizeTsvCell(tags);

      return `${front}\t${back}\t${safeTags}`;
    })
    .join('\n');
}

export function formatSavedWordsJson(
  words: SavedWord[],
  settings?: ExtensionSettings,
): string {
  const active = words.filter(isActiveWord);
  const payload: {
    version: number;
    exportedAt: string;
    savedWords: SavedWord[];
    settings?: ExtensionSettings;
  } = {
    version: 1,
    exportedAt: new Date().toISOString(),
    savedWords: active,
  };
  if (settings !== undefined) {
    payload.settings = settings;
  }
  return JSON.stringify(payload, null, 2);
}

export function exportSavedWords(
  words: SavedWord[],
  format: ExportFormat,
  settings?: ExtensionSettings,
): { content: string; mimeType: string; extension: string } {
  switch (format) {
    case 'csv':
      return {
        content: formatSavedWordsCsv(words),
        mimeType: 'text/csv;charset=utf-8',
        extension: 'csv',
      };
    case 'anki-tsv':
      return {
        content: formatSavedWordsAnkiTsv(words),
        mimeType: 'text/tab-separated-values;charset=utf-8',
        extension: 'tsv',
      };
    case 'json':
      return {
        content: formatSavedWordsJson(words, settings),
        mimeType: 'application/json;charset=utf-8',
        extension: 'json',
      };
  }
}

function parseCsvRows(input: string): string[][] | null {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
      if (input[i + 1] === '\n') i += 1;
    } else if (ch === '\n') {
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }

  if (inQuotes) return null;
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function normalizeTimestamp(raw: unknown, fallback: number): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw;
  }
  if (typeof raw === 'string' && raw.trim().length > 0) {
    const asNumber = Number(raw);
    if (Number.isFinite(asNumber) && asNumber > 0) return asNumber;
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeImportedWord(
  raw: Record<string, unknown>,
  now: number,
): SavedWord | null {
  if (raw.deletedAt != null) return null;

  const word = typeof raw.word === 'string' ? raw.word.trim() : '';
  const definition = typeof raw.definition === 'string' ? raw.definition.trim() : '';
  if (!word || !definition) return null;

  const savedAt = normalizeTimestamp(raw.savedAt, now);
  const updatedAt = normalizeTimestamp(raw.updatedAt, savedAt);
  const phonetic =
    typeof raw.phonetic === 'string' && raw.phonetic.trim().length > 0
      ? raw.phonetic.trim()
      : null;
  const partOfSpeech = typeof raw.partOfSpeech === 'string' ? raw.partOfSpeech.trim() : '';

  const entry: SavedWord = {
    word,
    phonetic,
    partOfSpeech,
    definition,
    savedAt,
    updatedAt,
  };

  if (typeof raw.example === 'string' && raw.example.trim()) {
    entry.example = raw.example.trim();
  }
  if (typeof raw.contextSentence === 'string' && raw.contextSentence.trim()) {
    entry.contextSentence = raw.contextSentence.trim();
  }
  if (typeof raw.sourceUrl === 'string' && raw.sourceUrl.trim()) {
    entry.sourceUrl = raw.sourceUrl.trim();
  }
  if (typeof raw.sourceTitle === 'string' && raw.sourceTitle.trim()) {
    entry.sourceTitle = raw.sourceTitle.trim();
  }
  if (typeof raw.notes === 'string' && raw.notes.trim()) {
    entry.notes = raw.notes.trim();
  }
  if (Array.isArray(raw.tags)) {
    const tags = raw.tags
      .filter((t): t is string => typeof t === 'string')
      .map((t) => t.trim())
      .filter(Boolean);
    if (tags.length > 0) entry.tags = tags;
  }
  if (
    raw.accent === 'us' ||
    raw.accent === 'uk' ||
    raw.accent === 'au' ||
    raw.accent === 'other'
  ) {
    entry.accent = raw.accent;
  }
  if (typeof raw.audioUrl === 'string' && raw.audioUrl.trim()) {
    entry.audioUrl = raw.audioUrl.trim();
  }
  if (isRecord(raw.srs)) {
    const srs = raw.srs;
    const validStatuses = new Set(['new', 'learning', 'review', 'relearning', 'mastered']);
    if (
      typeof srs.ease === 'number' &&
      typeof srs.interval === 'number' &&
      typeof srs.repetitions === 'number' &&
      typeof srs.dueAt === 'number' &&
      typeof srs.lapses === 'number' &&
      typeof srs.status === 'string' &&
      validStatuses.has(srs.status)
    ) {
      entry.srs = {
        ease: srs.ease,
        interval: srs.interval,
        repetitions: srs.repetitions,
        dueAt: srs.dueAt,
        lapses: srs.lapses,
        status: srs.status as NonNullable<SavedWord['srs']>['status'],
        ...(typeof srs.lastReviewedAt === 'number'
          ? { lastReviewedAt: srs.lastReviewedAt }
          : {}),
      };
    }
  }

  return savedWordSchema.safeParse(entry).data ?? null;
}

function deduplicateWords(candidates: SavedWord[]): { words: SavedWord[]; dupes: number } {
  const byKey = new Map<string, SavedWord>();
  let dupes = 0;

  for (const item of candidates) {
    const key = item.word.trim().toLowerCase();
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, item);
      continue;
    }
    dupes += 1;
    const existingTs = Math.max(existing.updatedAt ?? 0, existing.savedAt ?? 0);
    const itemTs = Math.max(item.updatedAt ?? 0, item.savedAt ?? 0);
    if (itemTs > existingTs) {
      byKey.set(key, item);
    }
  }

  return { words: Array.from(byKey.values()), dupes };
}

export function parseImportedWords(
  raw: string,
): { words: SavedWord[]; skipped: number; error?: string } {
  const cleaned = raw.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    return { words: [], skipped: 0, error: 'Import data is empty.' };
  }

  const now = Date.now();

  if (cleaned.startsWith('[') || cleaned.startsWith('{')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      return { words: [], skipped: 0, error: 'Invalid JSON format.' };
    }

    let list: unknown[];
    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (isRecord(parsed) && Array.isArray(parsed.savedWords)) {
      list = parsed.savedWords;
    } else {
      return {
        words: [],
        skipped: 0,
        error: 'JSON must be an array or an object with a savedWords array.',
      };
    }

    let skipped = 0;
    const valid: SavedWord[] = [];
    for (const item of list) {
      if (!isRecord(item)) {
        skipped += 1;
        continue;
      }
      const sanitized = sanitizeImportedWord(item, now);
      if (!sanitized) {
        skipped += 1;
        continue;
      }
      valid.push(sanitized);
    }

    const { words, dupes } = deduplicateWords(valid);
    return { words, skipped: skipped + dupes };
  }

  const parsedRows = parseCsvRows(cleaned);
  if (!parsedRows) return { words: [], skipped: 0, error: 'Unclosed quoted field in CSV.' };
  const rows = parsedRows.filter((row) =>
    row.some((cell) => cell.trim().length > 0),
  );
  if (rows.length < 2) {
    return {
      words: [],
      skipped: 0,
      error: 'CSV must include a header row and at least one word row.',
    };
  }

  const headerIndex = new Map<string, number>();
  rows[0].forEach((header, idx) => {
    headerIndex.set(stripFormulaGuard(header).trim().toLowerCase(), idx);
  });

  const col = (...names: string[]): number => {
    for (const name of names) {
      const idx = headerIndex.get(name);
      if (idx !== undefined) return idx;
    }
    return -1;
  };

  const wordIdx = col('word');
  const defIdx = col('definition');
  if (wordIdx === -1 || defIdx === -1) {
    return {
      words: [],
      skipped: 0,
      error: 'Unsupported format: expected JSON or CSV with Word and Definition headers.',
    };
  }

  const phoneticIdx = col('phonetic');
  const posIdx = col('part of speech', 'partofspeech', 'pos');
  const exampleIdx = col('example');
  const contextIdx = col('context', 'contextsentence', 'context sentence');
  const tagsIdx = col('tags');
  const notesIdx = col('notes');
  const sourceUrlIdx = col('source url', 'sourceurl');
  const savedAtIdx = col('saved at', 'savedat');

  const getCell = (row: string[], idx: number): string => {
    if (idx < 0 || idx >= row.length) return '';
    return stripFormulaGuard(row[idx]);
  };

  let skipped = 0;
  const valid: SavedWord[] = [];

  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i];
    const entry = sanitizeImportedWord(
      {
        word: getCell(row, wordIdx),
        definition: getCell(row, defIdx),
        savedAt: getCell(row, savedAtIdx),
        phonetic: getCell(row, phoneticIdx),
        partOfSpeech: getCell(row, posIdx),
        example: getCell(row, exampleIdx),
        contextSentence: getCell(row, contextIdx),
        tags: getCell(row, tagsIdx).split(';'),
        notes: getCell(row, notesIdx),
        sourceUrl: getCell(row, sourceUrlIdx),
      },
      now,
    );
    if (entry) valid.push(entry);
    else skipped += 1;
  }

  const { words, dupes } = deduplicateWords(valid);
  return { words, skipped: skipped + dupes };
}
