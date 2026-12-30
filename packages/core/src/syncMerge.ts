import { mergeActivity, mergedStreak } from './progress.ts';
import { statsXp } from './xp.ts';
import { mergePractice } from './practiceLog.ts';
import { DEFAULT_LEARNING_STATS, DEFAULT_SETTINGS } from './wordType.ts';
import type {
  ExtensionSettings,
  HistoryEntry,
  LearningStats,
  LookupHistoryEntry,
  SavedWord,
  SRSState,
  SyncPayload,
} from './wordType.ts';

export const SYNC_SCHEMA_VERSION = 1;
export const MAX_SYNC_HISTORY_ITEMS = 50;

function normalizeWordKey(word: string): string {
  return word.trim().toLowerCase();
}

export function deleteWordRecord({ word, savedAt }: SavedWord, now: number): SavedWord {
  return {
    word,
    savedAt,
    phonetic: null,
    partOfSpeech: '',
    definition: 'Removed',
    deletedAt: now,
    updatedAt: now,
  };
}

export function getWordMaxTimestamp(word: SavedWord): number {
  return Math.max(word.updatedAt ?? 0, word.savedAt ?? 0, word.deletedAt ?? 0);
}

function isTombstoned(word: SavedWord): boolean {
  if (typeof word.deletedAt !== 'number' || word.deletedAt <= 0) return false;
  return word.deletedAt >= Math.max(word.updatedAt ?? 0, word.savedAt ?? 0);
}

function stripStaleDeletedAt(word: SavedWord): SavedWord {
  if (typeof word.deletedAt === 'undefined') return { ...word };
  const copy: SavedWord = { ...word };
  delete copy.deletedAt;
  return copy;
}

function mergeTags(a?: string[], b?: string[]): string[] | undefined {
  const combined: string[] = [];
  const seen = new Set<string>();
  for (const list of [a, b]) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      if (typeof raw !== 'string') continue;
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const lower = trimmed.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      combined.push(trimmed);
    }
  }
  return combined.length > 0 ? combined : undefined;
}

function pickNewerSrs(a?: SRSState, b?: SRSState): SRSState | undefined {
  if (!a && !b) return undefined;
  if (a && !b) return { ...a };
  if (!a && b) return { ...b };
  const aReviewed = a!.lastReviewedAt ?? 0;
  const bReviewed = b!.lastReviewedAt ?? 0;
  if (bReviewed !== aReviewed) {
    return bReviewed > aReviewed ? { ...b! } : { ...a! };
  }
  if (b!.repetitions !== a!.repetitions) {
    return b!.repetitions > a!.repetitions ? { ...b! } : { ...a! };
  }
  return b!.dueAt > a!.dueAt ? { ...b! } : { ...a! };
}

function srsEqual(a?: SRSState, b?: SRSState): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.ease === b.ease &&
    a.interval === b.interval &&
    a.repetitions === b.repetitions &&
    a.dueAt === b.dueAt &&
    a.lastReviewedAt === b.lastReviewedAt &&
    a.lapses === b.lapses &&
    a.status === b.status
  );
}

function tagsEqual(a?: string[], b?: string[]): boolean {
  const la = a ?? [];
  const lb = b ?? [];
  if (la.length !== lb.length) return false;
  for (let i = 0; i < la.length; i += 1) {
    if (la[i] !== lb[i]) return false;
  }
  return true;
}

export function mergeSavedWords(
  local: SavedWord[],
  remote: SavedWord[],
): { merged: SavedWord[]; added: number; updated: number; deleted: number } {
  const map = new Map<string, SavedWord>();
  let added = 0;
  let updated = 0;
  let deleted = 0;

  for (const item of local) {
    if (!item || typeof item.word !== 'string') continue;
    const key = normalizeWordKey(item.word);
    if (!key) continue;

    const existing = map.get(key);
    if (!existing) {
      map.set(key, isTombstoned(item) ? { ...item } : stripStaleDeletedAt(item));
      continue;
    }

    const existingTs = getWordMaxTimestamp(existing);
    const itemTs = getWordMaxTimestamp(item);
    const existingTomb = isTombstoned(existing);
    const itemTomb = isTombstoned(item);

    if (itemTs > existingTs || (itemTs === existingTs && itemTomb && !existingTomb)) {
      map.set(key, itemTomb ? { ...item } : stripStaleDeletedAt(item));
    }
  }

  for (const remoteItem of remote) {
    if (!remoteItem || typeof remoteItem.word !== 'string') continue;
    const key = normalizeWordKey(remoteItem.word);
    if (!key) continue;

    const remoteTomb = isTombstoned(remoteItem);
    const normalizedRemote = remoteTomb ? { ...remoteItem } : stripStaleDeletedAt(remoteItem);
    const localItem = map.get(key);

    if (!localItem) {
      map.set(key, normalizedRemote);
      if (!remoteTomb) {
        added += 1;
      }
      continue;
    }

    const localTs = getWordMaxTimestamp(localItem);
    const remoteTs = getWordMaxTimestamp(normalizedRemote);
    const localTomb = isTombstoned(localItem);

    if (remoteTs > localTs) {
      map.set(key, normalizedRemote);
      if (remoteTomb) {
        if (!localTomb) deleted += 1;
      } else {
        updated += 1;
      }
      continue;
    }

    if (localTs > remoteTs) {
      continue;
    }

    // Exact timestamp tie
    if (remoteTomb && !localTomb) {
      map.set(key, normalizedRemote);
      deleted += 1;
      continue;
    }
    if (localTomb) {
      continue;
    }

    // Both active with identical timestamps: merge tags + SRS tiebreak + backfill missing fields
    const mergedTags = mergeTags(localItem.tags, normalizedRemote.tags);
    const mergedSrs = pickNewerSrs(localItem.srs, normalizedRemote.srs);

    const next: SavedWord = {
      ...normalizedRemote,
      ...localItem,
      phonetic: localItem.phonetic ?? normalizedRemote.phonetic,
      example: localItem.example ?? normalizedRemote.example,
      contextSentence: localItem.contextSentence ?? normalizedRemote.contextSentence,
      sourceUrl: localItem.sourceUrl ?? normalizedRemote.sourceUrl,
      sourceTitle: localItem.sourceTitle ?? normalizedRemote.sourceTitle,
      notes: localItem.notes ?? normalizedRemote.notes,
      accent: localItem.accent ?? normalizedRemote.accent,
      audioUrl: localItem.audioUrl ?? normalizedRemote.audioUrl,
      ...(mergedTags ? { tags: mergedTags } : {}),
      ...(mergedSrs ? { srs: mergedSrs } : {}),
    };

    const changed =
      !tagsEqual(localItem.tags, next.tags) ||
      !srsEqual(localItem.srs, next.srs) ||
      localItem.example !== next.example ||
      localItem.contextSentence !== next.contextSentence ||
      localItem.sourceUrl !== next.sourceUrl ||
      localItem.sourceTitle !== next.sourceTitle ||
      localItem.notes !== next.notes ||
      localItem.phonetic !== next.phonetic ||
      localItem.accent !== next.accent ||
      localItem.audioUrl !== next.audioUrl;

    if (changed) {
      updated += 1;
    }
    map.set(key, next);
  }

  const merged = Array.from(map.values()).sort((a, b) => {
    const aTomb = isTombstoned(a);
    const bTomb = isTombstoned(b);
    if (aTomb !== bTomb) return aTomb ? 1 : -1;
    if (aTomb && bTomb) return (b.deletedAt ?? 0) - (a.deletedAt ?? 0);
    return (b.savedAt ?? 0) - (a.savedAt ?? 0);
  });

  return {
    merged: merged.map((item) =>
      isTombstoned(item) ? deleteWordRecord(item, item.deletedAt!) : item,
    ),
    added,
    updated,
    deleted,
  };
}

export function mergeSettings(
  local: ExtensionSettings,
  remote: ExtensionSettings,
): ExtensionSettings {
  const localTs = typeof local.updatedAt === 'number' ? local.updatedAt : 0;
  const remoteTs = typeof remote.updatedAt === 'number' ? remote.updatedAt : 0;

  const localClientId =
    typeof local.googleClientId === 'string' && local.googleClientId.trim().length > 0
      ? local.googleClientId.trim()
      : undefined;
  const remoteClientId =
    typeof remote.googleClientId === 'string' && remote.googleClientId.trim().length > 0
      ? remote.googleClientId.trim()
      : undefined;

  const remoteWins = remoteTs > localTs;
  const winner = remoteWins ? remote : local;
  const loser = remoteWins ? local : remote;

  const merged: ExtensionSettings = {
    ...DEFAULT_SETTINGS,
    ...loser,
    ...winner,
    updatedAt: Math.max(localTs, remoteTs) || undefined,
  };

  if (remoteWins) {
    // Preserve local clientId when remote lacks one.
    const clientId = remoteClientId ?? localClientId;
    if (clientId) {
      merged.googleClientId = clientId;
    } else {
      delete merged.googleClientId;
    }
  } else if (localClientId) {
    merged.googleClientId = localClientId;
  } else {
    delete merged.googleClientId;
  }

  return merged;
}

function toLookupHistoryEntry(entry: HistoryEntry): LookupHistoryEntry | null {
  if (typeof entry === 'string') {
    const trimmed = entry.trim();
    return trimmed ? { word: trimmed, lookedUpAt: 0 } : null;
  }
  if (!entry || typeof entry !== 'object' || typeof entry.word !== 'string') {
    return null;
  }
  const trimmed = entry.word.trim();
  if (!trimmed) return null;
  return {
    ...entry,
    word: trimmed,
    lookedUpAt:
      typeof entry.lookedUpAt === 'number' && Number.isFinite(entry.lookedUpAt)
        ? entry.lookedUpAt
        : 0,
  };
}

function historyRichnessScore(entry: LookupHistoryEntry): number {
  let score = 0;
  if (entry.sourceUrl) score += 2;
  if (entry.sourceTitle) score += 1;
  if (entry.partOfSpeech) score += 1;
  if (entry.phonetic) score += 1;
  if (typeof entry.count === 'number' && entry.count > 0) score += 1;
  if (entry.word !== entry.word.toLowerCase()) score += 1;
  return score;
}

export function mergeHistory(
  local: HistoryEntry[],
  remote: HistoryEntry[],
  maxItems = MAX_SYNC_HISTORY_ITEMS,
): LookupHistoryEntry[] {
  const map = new Map<string, LookupHistoryEntry>();

  for (const raw of [...local, ...remote]) {
    const entry = toLookupHistoryEntry(raw);
    if (!entry) continue;
    const key = normalizeWordKey(entry.word);
    if (!key) continue;

    const existing = map.get(key);
    if (!existing) {
      map.set(key, entry);
      continue;
    }

    if (entry.lookedUpAt > existing.lookedUpAt) {
      map.set(key, {
        ...existing,
        ...entry,
        count: Math.max(existing.count ?? 0, entry.count ?? 0) || undefined,
      });
    } else if (entry.lookedUpAt === existing.lookedUpAt) {
      const winner =
        historyRichnessScore(entry) > historyRichnessScore(existing) ? entry : existing;
      const loser = winner === entry ? existing : entry;
      map.set(key, {
        ...loser,
        ...winner,
        count: Math.max(existing.count ?? 0, entry.count ?? 0) || undefined,
      });
    } else {
      const mergedCount = Math.max(existing.count ?? 0, entry.count ?? 0);
      if (mergedCount > (existing.count ?? 0)) {
        map.set(key, { ...existing, count: mergedCount });
      }
    }
  }

  return Array.from(map.values())
    .sort((a, b) => b.lookedUpAt - a.lookedUpAt || a.word.localeCompare(b.word))
    .slice(0, Math.max(0, maxItems));
}

function compareIsoDate(a?: string, b?: string): number {
  const da = a ?? '';
  const db = b ?? '';
  if (da === db) return 0;
  return da > db ? 1 : -1;
}

export function mergeStats(local: LearningStats, remote: LearningStats): LearningStats {
  const safeLocal: LearningStats = { ...DEFAULT_LEARNING_STATS, ...local };
  const safeRemote: LearningStats = { ...DEFAULT_LEARNING_STATS, ...remote };

  const totalLookups = Math.max(safeLocal.totalLookups, safeRemote.totalLookups);
  const totalReviews = Math.max(safeLocal.totalReviews, safeRemote.totalReviews);
  const correctReviews = Math.min(
    totalReviews,
    Math.max(safeLocal.correctReviews, safeRemote.correctReviews),
  );

  const studyCmp = compareIsoDate(safeLocal.lastStudyDate, safeRemote.lastStudyDate);
  let lastStudyDate: string | undefined;
  const activity = mergeActivity(safeLocal, safeRemote);
  const streakDays = mergedStreak(safeLocal, safeRemote, activity);
  let todayReviews: number;

  if (studyCmp > 0) {
    lastStudyDate = safeLocal.lastStudyDate;
    todayReviews = safeLocal.todayReviews;
  } else if (studyCmp < 0) {
    lastStudyDate = safeRemote.lastStudyDate;
    todayReviews = safeRemote.todayReviews;
  } else {
    lastStudyDate = safeLocal.lastStudyDate ?? safeRemote.lastStudyDate;
    todayReviews = Math.max(safeLocal.todayReviews, safeRemote.todayReviews);
  }

  const lookupCmp = compareIsoDate(safeLocal.lastLookupDate, safeRemote.lastLookupDate);
  let lastLookupDate: string | undefined;
  let todayLookups: number;

  if (lookupCmp > 0) {
    lastLookupDate = safeLocal.lastLookupDate;
    todayLookups = safeLocal.todayLookups;
  } else if (lookupCmp < 0) {
    lastLookupDate = safeRemote.lastLookupDate;
    todayLookups = safeRemote.todayLookups;
  } else {
    lastLookupDate = safeLocal.lastLookupDate ?? safeRemote.lastLookupDate;
    todayLookups = Math.max(safeLocal.todayLookups, safeRemote.todayLookups);
  }

  const longestStreakDays = Math.max(
    safeLocal.longestStreakDays,
    safeRemote.longestStreakDays,
    streakDays,
  );

  const localUpdated = safeLocal.updatedAt ?? 0;
  const remoteUpdated = safeRemote.updatedAt ?? 0;
  const goalUpdatedAt = Math.max(safeLocal.goalUpdatedAt ?? 0, safeRemote.goalUpdatedAt ?? 0);
  const remoteGoal = goalUpdatedAt
    ? (safeRemote.goalUpdatedAt ?? 0) > (safeLocal.goalUpdatedAt ?? 0)
    : remoteUpdated > localUpdated;
  const dailyGoal =
    (remoteGoal ? safeRemote : safeLocal).dailyGoal || DEFAULT_LEARNING_STATS.dailyGoal;

  const streakTarget =
    (safeRemote.streakTarget?.updatedAt ?? -1) > (safeLocal.streakTarget?.updatedAt ?? -1)
      ? safeRemote.streakTarget
      : safeLocal.streakTarget;
  const updatedAt = Math.max(localUpdated, remoteUpdated);

  return {
    totalLookups,
    totalReviews,
    correctReviews,
    streakDays,
    longestStreakDays,
    ...(lastStudyDate ? { lastStudyDate } : {}),
    ...(lastLookupDate ? { lastLookupDate } : {}),
    dailyGoal,
    ...(goalUpdatedAt ? { goalUpdatedAt } : {}),
    ...(streakTarget ? { streakTarget } : {}),
    ...(activity.length ? { activity } : {}),
    todayReviews,
    todayLookups,
    ...(safeLocal.xp !== undefined || safeRemote.xp !== undefined
      ? { xp: Math.max(statsXp(safeLocal), statsXp(safeRemote)) }
      : {}),
    ...((remoteUpdated > localUpdated ? safeRemote : safeLocal).muted ? { muted: true } : {}),
    ...(updatedAt > 0 ? { updatedAt } : {}),
  };
}

export function mergeSyncPayloads(
  local: SyncPayload,
  remote: SyncPayload,
): { payload: SyncPayload; added: number; updated: number; deleted: number } {
  const wordsResult = mergeSavedWords(local.savedWords ?? [], remote.savedWords ?? []);
  const historyClearedAt = Math.max(
    local.meta?.historyClearedAt ?? 0,
    remote.meta?.historyClearedAt ?? 0,
  );
  const history = mergeHistory(
    local.history ?? [],
    remote.history ?? [],
    MAX_SYNC_HISTORY_ITEMS,
  ).filter((item) => !historyClearedAt || item.lookedUpAt > historyClearedAt);
  const settings = mergeSettings(
    local.settings ?? DEFAULT_SETTINGS,
    remote.settings ?? DEFAULT_SETTINGS,
  );
  const stats = mergeStats(
    local.stats ?? DEFAULT_LEARNING_STATS,
    remote.stats ?? DEFAULT_LEARNING_STATS,
  );

  const lastModifiedAt = Math.max(
    local.meta?.lastModifiedAt ?? 0,
    remote.meta?.lastModifiedAt ?? 0,
  );
  const revision = Math.max(local.meta?.revision ?? 0, remote.meta?.revision ?? 0) + 1;
  const driveFileId = local.meta?.driveFileId ?? remote.meta?.driveFileId;

  const payload: SyncPayload = {
    meta: {
      schemaVersion: Math.max(
        local.meta?.schemaVersion ?? SYNC_SCHEMA_VERSION,
        remote.meta?.schemaVersion ?? SYNC_SCHEMA_VERSION,
        SYNC_SCHEMA_VERSION,
      ),
      deviceId: local.meta?.deviceId || remote.meta?.deviceId || 'unknown-device',
      ...(historyClearedAt ? { historyClearedAt } : {}),
      lastSyncedAt: local.meta?.lastSyncedAt ?? remote.meta?.lastSyncedAt,
      lastModifiedAt,
      ...(driveFileId ? { driveFileId } : {}),
      revision,
      strategy: 'lww',
    },
    displayName: local.displayName ?? remote.displayName,
    savedWords: wordsResult.merged,
    history,
    ...(local.practice || remote.practice
      ? { practice: mergePractice(local.practice ?? [], remote.practice ?? []) }
      : {}),
    settings,
    stats,
  };

  return {
    payload,
    added: wordsResult.added,
    updated: wordsResult.updated,
    deleted: wordsResult.deleted,
  };
}

export function mergeImport(raw: SavedWord[], words: SavedWord[]) {
  // An explicit restore should recover a cleared wordbook. Give restored words
  // a new write timestamp so a subsequent Drive merge preserves this choice.
  const deleted = new Map<string, number>();
  for (const item of raw) {
    if (item.deletedAt) deleted.set(item.word.trim().toLowerCase(), item.deletedAt);
  }
  const restored = words.map((item) => {
    const deletedAt = deleted.get(item.word.trim().toLowerCase());
    return deletedAt && !item.deletedAt
      ? { ...item, updatedAt: Math.max(Date.now(), deletedAt + 1, item.updatedAt ?? 0) }
      : item;
  });
  return mergeSavedWords(raw, restored);
}
