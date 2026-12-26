import { learningProgress, studyDay, XP_PER_LEVEL } from '@gloss/core';
import { useMemo, useState } from 'react';
import { Award, BookOpen, Database, Flame, Search, Target, Trash2 } from 'lucide-react';
import { getWordSRS, isDueForReview } from '../services/srsService';
import type { ThemeTokens } from '../styles/theme';
import type { CacheStats, LearningStats, SavedWord } from '../types/wordType';

interface StatsPanelProps {
  tokens: ThemeTokens;
  savedWords: SavedWord[];
  stats: LearningStats;
  cacheStats: CacheStats | null;
  onClearCache: () => Promise<void> | void;
  onOpenStudy: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getDayKey(daysAgo: number): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getShortDayLabel(daysAgo: number): string {
  if (daysAgo === 0) return 'Today';
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toLocaleDateString(undefined, { weekday: 'narrow' });
}

export const StatsPanel = ({
  tokens,
  savedWords,
  stats,
  cacheStats,
  onClearCache,
  onOpenStudy,
}: StatsPanelProps) => {
  const [rangeDays, setRangeDays] = useState<7 | 14>(7);
  const [confirmClearCache, setConfirmClearCache] = useState(false);
  const [now] = useState(() => Date.now());

  const breakdown = useMemo(() => {
    let due = 0;
    let learning = 0;
    let mastered = 0;
    let newCount = 0;
    for (const w of savedWords) {
      if (w.deletedAt) continue;
      const srs = getWordSRS(w, now);
      if (isDueForReview(w, now)) due += 1;
      if (srs.status === 'mastered') mastered += 1;
      else if (srs.status === 'learning' || srs.status === 'relearning' || srs.status === 'review')
        learning += 1;
      else newCount += 1;
    }
    return {
      total: savedWords.filter((w) => !w.deletedAt).length,
      due,
      learning,
      mastered,
      newCount,
    };
  }, [savedWords, now]);

  const progress = learningProgress(stats, now);
  // Older libraries may only have per-word last review dates.
  const activity = useMemo(() => {
    const counts = new Map<string, number>();
    for (const w of savedWords) {
      if (w.deletedAt || !w.srs?.lastReviewedAt) continue;
      const key = studyDay(w.srs.lastReviewedAt);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const row of stats.activity ?? []) {
      counts.set(row.day, Math.max(counts.get(row.day) ?? 0, row.reviews));
    }
    const todayKey = getDayKey(0);
    if (progress.todayReviewed > (counts.get(todayKey) ?? 0)) {
      counts.set(todayKey, progress.todayReviewed);
    }

    const days = Array.from({ length: rangeDays }, (_, idx) => {
      const daysAgo = rangeDays - 1 - idx;
      const key = getDayKey(daysAgo);
      return {
        key,
        label: getShortDayLabel(daysAgo),
        count: counts.get(key) ?? 0,
        isToday: daysAgo === 0,
      };
    });

    const max = Math.max(1, ...days.map((d) => d.count));
    return { days, max };
  }, [savedWords, progress.todayReviewed, rangeDays, stats.activity]);

  const effectiveGoal = Math.max(1, stats.dailyGoal || 10);
  const goalPct = Math.min(100, Math.round((progress.todayReviewed / effectiveGoal) * 100));
  const accuracy =
    stats.totalReviews > 0 ? Math.round((stats.correctReviews / stats.totalReviews) * 100) : null;

  const ringRadius = 26;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - (goalPct / 100) * ringCircumference;

  return (
    <div
      className="gloss-panel-enter"
      style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
    >
      {/* Streak + Daily Goal Hero */}
      <section
        style={{
          borderRadius: 14,
          border: `1px solid ${tokens.border}`,
          background: tokens.surface,
          boxShadow: tokens.elevationSm,
          padding: '13px 14px',
          display: 'flex',
          alignItems: 'center',
          gap: 14,
        }}
      >
        {/* SVG progress ring */}
        <div style={{ position: 'relative', width: 64, height: 64, flexShrink: 0 }}>
          <svg width={64} height={64} viewBox="0 0 64 64" aria-hidden="true">
            <circle
              cx={32}
              cy={32}
              r={ringRadius}
              fill="none"
              stroke={tokens.surfaceAlt}
              strokeWidth={6}
            />
            <circle
              cx={32}
              cy={32}
              r={ringRadius}
              fill="none"
              stroke={goalPct >= 100 ? tokens.success : tokens.accent}
              strokeWidth={6}
              strokeLinecap="round"
              strokeDasharray={ringCircumference}
              strokeDashoffset={ringOffset}
              transform="rotate(-90 32 32)"
              style={{ transition: 'stroke-dashoffset 0.3s ease' }}
            />
          </svg>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              lineHeight: 1.05,
            }}
          >
            <span style={{ fontSize: 13.5, fontWeight: 800, color: tokens.text }}>{goalPct}%</span>
            <span style={{ fontSize: 9, fontWeight: 600, color: tokens.textSubtle }}>GOAL</span>
          </div>
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Flame size={15} color={progress.streak > 0 ? tokens.warning : tokens.textSubtle} />
            <span style={{ fontSize: 15, fontWeight: 800, color: tokens.text }}>
              {progress.streak} day{progress.streak === 1 ? '' : 's'}
            </span>
            <span style={{ fontSize: 11, color: tokens.textSubtle }}>streak</span>
          </div>
          <div style={{ fontSize: 12, color: tokens.textMuted, marginTop: 3 }}>
            <strong style={{ color: tokens.textSecondary }}>{progress.todayReviewed}</strong> /{' '}
            {effectiveGoal} reviews today
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
            {breakdown.due > 0 && (
              <button
                type="button"
                onClick={onOpenStudy}
                style={{
                  border: `1px solid ${tokens.accentBorder}`,
                  background: tokens.accentSoft,
                  color: tokens.accentText,
                  borderRadius: 7,
                  padding: '3px 8px',
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Study {breakdown.due} due
              </button>
            )}
            <span style={{ fontSize: 11, color: tokens.textSubtle }}>
              Best: {stats.longestStreakDays}d
            </span>
          </div>
        </div>
      </section>

      <section
        style={{
          background: tokens.accentSoft,
          color: tokens.accentText,
          borderRadius: 12,
          padding: '11px 15px',
        }}
      >
        <div
          style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 800 }}
        >
          <Award size={18} /> Level {progress.level}
          <span style={{ marginLeft: 'auto' }}>{progress.xp} XP</span>
        </div>
        <div
          style={{
            background: tokens.accentBorder,
            height: 7,
            margin: '8px 0 5px',
            borderRadius: 6,
          }}
        >
          <div
            style={{
              background: tokens.accent,
              borderRadius: 6,
              height: '100%',
              width: `${(progress.xpInLevel * 100) / XP_PER_LEVEL}%`,
            }}
          />
        </div>
        <small>
          {progress.xpToNext} XP to level {progress.level + 1}
        </small>
      </section>

      {/* Wordbook Breakdown */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
        {[
          { label: 'Saved', value: breakdown.total, color: tokens.text, bg: tokens.surface },
          { label: 'Due', value: breakdown.due, color: tokens.warning, bg: tokens.warningBg },
          { label: 'Learning', value: breakdown.learning, color: tokens.info, bg: tokens.infoBg },
          {
            label: 'Mastered',
            value: breakdown.mastered,
            color: tokens.mastered,
            bg: tokens.masteredBg,
          },
        ].map((item) => (
          <div
            key={item.label}
            style={{
              borderRadius: 11,
              border: `1px solid ${tokens.border}`,
              background: item.bg,
              padding: '9px 6px',
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: 17, fontWeight: 800, color: item.color, lineHeight: 1.1 }}>
              {item.value}
            </div>
            <div
              style={{
                fontSize: 10,
                fontWeight: 600,
                color: tokens.textMuted,
                marginTop: 3,
              }}
            >
              {item.label}
            </div>
          </div>
        ))}
      </div>

      {/* Lookups / Reviews / Accuracy */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
        {[
          { icon: Search, label: 'Lookups', value: stats.totalLookups },
          { icon: BookOpen, label: 'Reviews', value: stats.totalReviews },
          { icon: Target, label: 'Accuracy', value: accuracy !== null ? `${accuracy}%` : '—' },
        ].map(({ icon: Icon, label, value }) => (
          <div
            key={label}
            style={{
              borderRadius: 11,
              border: `1px solid ${tokens.border}`,
              background: tokens.surface,
              padding: '9px 10px',
              display: 'flex',
              alignItems: 'center',
              gap: 7,
            }}
          >
            <Icon size={14} color={tokens.accentText} style={{ flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: tokens.text, lineHeight: 1.1 }}>
                {value}
              </div>
              <div style={{ fontSize: 10, color: tokens.textSubtle }}>{label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Activity Chart (Pure CSS Bars) */}
      <section
        aria-label="Review activity chart"
        style={{
          borderRadius: 14,
          border: `1px solid ${tokens.border}`,
          background: tokens.surface,
          padding: '11px 13px',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 12,
              fontWeight: 700,
              color: tokens.text,
            }}
          >
            <Award size={13} color={tokens.accentText} />
            <span>Review activity</span>
          </span>
          <div
            role="radiogroup"
            aria-label="Chart range"
            style={{
              display: 'inline-flex',
              gap: 2,
              padding: 2,
              borderRadius: 7,
              background: tokens.surfaceAlt,
            }}
          >
            {([7, 14] as const).map((days) => {
              const active = rangeDays === days;
              return (
                <button
                  key={days}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setRangeDays(days)}
                  style={{
                    border: 'none',
                    borderRadius: 5,
                    padding: '2px 7px',
                    fontSize: 10.5,
                    fontWeight: active ? 700 : 500,
                    background: active ? tokens.surface : 'transparent',
                    color: active ? tokens.text : tokens.textMuted,
                    cursor: 'pointer',
                  }}
                >
                  {days}d
                </button>
              );
            })}
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${rangeDays}, 1fr)`,
            gap: rangeDays === 14 ? 3 : 6,
            alignItems: 'end',
            height: 76,
            paddingTop: 6,
          }}
        >
          {activity.days.map((day) => {
            const heightPct =
              day.count > 0 ? Math.max(12, Math.round((day.count / activity.max) * 100)) : 6;
            return (
              <div
                key={day.key}
                title={`${day.key}: ${day.count} review${day.count === 1 ? '' : 's'}`}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  gap: 4,
                  height: '100%',
                }}
              >
                <div
                  style={{
                    width: '100%',
                    maxWidth: rangeDays === 14 ? 14 : 26,
                    height: `${heightPct}%`,
                    borderRadius: 5,
                    background:
                      day.count > 0
                        ? day.isToday
                          ? tokens.accent
                          : tokens.accentBorder
                        : tokens.surfaceAlt,
                    transition: 'height 0.25s ease',
                  }}
                />
                <span
                  style={{
                    fontSize: rangeDays === 14 ? 8.5 : 10,
                    fontWeight: day.isToday ? 700 : 500,
                    color: day.isToday ? tokens.accentText : tokens.textSubtle,
                    lineHeight: 1,
                  }}
                >
                  {day.isToday ? (rangeDays === 14 ? 'T' : 'Today') : day.label}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Cache Stats */}
      <section
        style={{
          borderRadius: 14,
          border: `1px solid ${tokens.border}`,
          background: tokens.surface,
          padding: '10px 13px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
          <Database size={15} color={tokens.textMuted} style={{ flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: tokens.text }}>
              Dictionary cache
            </div>
            <div style={{ fontSize: 11, color: tokens.textMuted }}>
              {cacheStats
                ? `${cacheStats.entries} words · ${formatBytes(cacheStats.approxBytes)} · ${cacheStats.hits} hits`
                : 'Local offline cache'}
            </div>
          </div>
        </div>
        {confirmClearCache ? (
          <div style={{ display: 'inline-flex', gap: 4, flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => setConfirmClearCache(false)}
              style={{
                border: `1px solid ${tokens.border}`,
                background: tokens.surfaceAlt,
                color: tokens.textSecondary,
                borderRadius: 7,
                padding: '4px 7px',
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              No
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmClearCache(false);
                void onClearCache();
              }}
              style={{
                border: `1px solid ${tokens.dangerBorder}`,
                background: tokens.dangerBg,
                color: tokens.danger,
                borderRadius: 7,
                padding: '4px 8px',
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Clear
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={!cacheStats || cacheStats.entries === 0}
            onClick={() => setConfirmClearCache(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              border: `1px solid ${tokens.border}`,
              background: tokens.surfaceAlt,
              color: tokens.textSecondary,
              borderRadius: 8,
              padding: '5px 9px',
              fontSize: 11.5,
              fontWeight: 600,
              cursor: cacheStats && cacheStats.entries > 0 ? 'pointer' : 'default',
              opacity: cacheStats && cacheStats.entries > 0 ? 1 : 0.5,
              flexShrink: 0,
            }}
          >
            <Trash2 size={11} />
            <span>Clear</span>
          </button>
        )}
      </section>
    </div>
  );
};
