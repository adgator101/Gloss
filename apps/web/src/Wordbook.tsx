import { useState } from 'react';
import { ChevronDown, ChevronRight, Search, Tag } from 'lucide-react';
import {
  getWordSRS,
  isDueForReview,
  practiceKey,
  type computeWordStats,
  type SavedWord,
} from '@gloss/core';

export function Wordbook({
  words,
  now,
  overview,
  edit,
}: {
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
  const visible = words.filter((item) => {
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
      {visible.length ? (
        <div className="word-list">
          <div className="columns">
            <span>Word</span>
            <span>Definition</span>
            <span>Tags</span>
            <span>Progress</span>
          </div>
          {visible.map((item) => {
            const status = getWordSRS(item, now).status;
            return (
              <button
                key={practiceKey(item.word)}
                className="columns entry"
                onClick={() => edit(item)}
              >
                <span>
                  <strong>{item.word}</strong> <em>{item.partOfSpeech}</em>
                </span>
                <span className="meaning">{item.definition}</span>
                <span className="tags">{item.tags?.join(', ') || '—'}</span>
                <span className={'status ' + status}>{status}</span>
                <ChevronRight />
              </button>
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
