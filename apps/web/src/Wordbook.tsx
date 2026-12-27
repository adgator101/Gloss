import { useState } from 'react';
import { ArrowRight, ChevronDown, History, Search, Tag } from 'lucide-react';
import {
  getWordSRS,
  isDueForReview,
  practiceKey,
  type computeWordStats,
  type SavedWord,
} from '@gloss/core';

import { SkillDots } from './WordSkills.tsx';
import type { useWordProgress } from './useWordProgress.ts';

export function Wordbook({
  activity,
  onPick,
  onHistory,
  busy,
  words,
  now,
  overview,
  edit,
}: {
  activity: ReturnType<typeof useWordProgress>;
  onPick: (item: SavedWord) => void;
  onHistory: (item: SavedWord) => void;
  busy: boolean;
  words: SavedWord[];
  now: number;
  overview: ReturnType<typeof computeWordStats>;
  edit: (item: SavedWord) => void;
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All words');
  const [tag, setTag] = useState('');
  function resetFilters() {
    setFilter('All words');
    setTag('');
    setSearch('');
  }

  const tags = [...new Set(words.flatMap((item) => item.tags ?? []))].sort();
  const activeTag = tags.includes(tag) ? tag : '';
  const term = search.trim().toLowerCase();
  const needsRecall = (item: SavedWord) =>
    activity.skills.get(practiceKey(item.word))?.recall !== 'first';
  const visible = words.filter((item) => {
    if (filter === 'Need recall' && !needsRecall(item)) return false;
    if (filter === 'Due now' && !isDueForReview(item, now)) return false;
    if (filter === 'Mastered' && getWordSRS(item, now).status !== 'mastered') return false;
    if (activeTag && !item.tags?.includes(activeTag)) return false;
    return [
      item.word,
      item.definition,
      item.contextSentence,
      item.notes,
      item.sourceTitle,
      ...(item.tags ?? []),
    ].some((text) => text?.toLowerCase().includes(term));
  });

  return (
    <section className="collection">
      <div className="tools">
        <div className="tabs">
          {Object.entries({
            'All words': overview.total,
            'Due now': overview.due,
            ...(activity.sessions ? { 'Need recall': words.filter(needsRecall).length } : {}),
            Mastered: overview.mastered,
          }).map(([label, count]) => (
            <button key={label} aria-pressed={filter === label} onClick={() => setFilter(label)}>
              {label} <span>{count}</span>
            </button>
          ))}
        </div>
        <label className="search">
          <Search />
          <input
            type="search"
            aria-label="Search words"
            placeholder="Search words, notes…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {tags.length > 0 && (
          <label className="tag-filter">
            <Tag />
            <select
              aria-label="Filter by tag"
              value={activeTag}
              onChange={(e) => setTag(e.target.value)}
            >
              <option value="">All tags</option>
              {tags.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <ChevronDown />
          </label>
        )}
      </div>
      {activity.error && <p role="alert">{activity.error}</p>}
      {activity.sessions && (
        <div className="skill-key">
          <span>
            <i data-result="first">✓</i> First try
          </span>
          <span>
            <i data-result="retry">↺</i> After a retry
          </span>
          <span>
            <i data-result="miss">×</i> Try again
          </span>
          <span>
            <i /> Not practiced
          </span>
        </div>
      )}
      {visible.length ? (
        <div className="word-list">
          <div className="word-row table-head">
            <div className="columns">
              <span>Word</span>
              <span>Definition</span>
              <span>Tags</span>
              <span>Status</span>
              <span className="skill-head">
                <span>Meaning</span>
                <span>Recall</span>
                <span>Use</span>
                <span>Later</span>
              </span>
            </div>
            <span>Actions</span>
          </div>
          {visible.map((item) => {
            const status = getWordSRS(item, now).status;
            return (
              <div className="word-row" key={practiceKey(item.word)}>
                <button
                  className="columns entry"
                  title="Edit word"
                  disabled={busy}
                  onClick={() => edit(item)}
                >
                  <span>
                    <strong>{item.word}</strong> <em>{item.partOfSpeech}</em>
                  </span>
                  <span className="meaning">{item.definition}</span>
                  <span className="tags">{item.tags?.join(', ') || '—'}</span>
                  <span className={'status ' + status}>{status}</span>
                  {activity.sessions ? (
                    <SkillDots skills={activity.skills.get(practiceKey(item.word)) ?? {}} />
                  ) : (
                    <span>—</span>
                  )}
                </button>
                <div className="word-actions">
                  <button
                    aria-label={'History for ' + item.word}
                    title="View word history"
                    disabled={busy || !activity.sessions}
                    onClick={() => onHistory(item)}
                  >
                    <History />
                  </button>
                  <button
                    className="practice-word"
                    aria-label={'Practice ' + item.word}
                    title="Practice this word"
                    disabled={busy || !activity.sessions}
                    onClick={() => onPick(item)}
                  >
                    <ArrowRight />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="no-match">
          No words match these filters.{' '}
          <button className="btn" onClick={resetFilters}>
            Clear filters
          </button>
        </div>
      )}
    </section>
  );
}
