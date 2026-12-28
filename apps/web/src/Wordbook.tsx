import { useState } from 'react';
import { ArrowRight, ChevronDown, History, Search, Tag, LayoutGrid, Rows3 } from 'lucide-react';
import {
  getWordSRS,
  isDueForReview,
  practiceKey,
  type computeWordStats,
  type SavedWord,
} from '@gloss/core';

import { SkillResults } from './WordSkills.tsx';
import './wordbook.css';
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
  const [cards, setCards] = useState(true);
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
      <div className="browse-options">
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
        <div className="view-choice" role="group" aria-label="Wordbook view">
          <button
            aria-label="Card view"
            title="Card view"
            aria-pressed={cards}
            onClick={() => setCards(true)}
          >
            <LayoutGrid />
          </button>
          <button
            aria-label="List view"
            title="List view"
            aria-pressed={!cards}
            onClick={() => setCards(false)}
          >
            <Rows3 />
          </button>
        </div>
      </div>
      {activity.error && <p role="alert">{activity.error}</p>}
      {visible.length ? (
        <ul className={cards ? 'word-list cards' : 'word-list'}>
          {visible.map((item) => {
            const status = getWordSRS(item, now).status;
            const due = isDueForReview(item, now);
            const tags = item.tags?.filter((t) => t !== 'Starter' && t !== activeTag);
            return (
              <li data-due={due} className="word-row" key={practiceKey(item.word)}>
                <button
                  className="entry"
                  title="Edit word"
                  disabled={busy}
                  onClick={() => edit(item)}
                >
                  <span className="entry-word">
                    <strong>{item.word}</strong> <em>{item.partOfSpeech}</em>
                  </span>
                  <span>
                    <span className="meaning">{item.definition}</span>
                    {!!tags?.length && <span className="tags">{tags.join(' · ')}</span>}
                    <SkillResults skills={activity.skills.get(practiceKey(item.word))} />
                  </span>
                  {!cards && <span className={'status ' + status}>{status}</span>}
                </button>
                <div className="word-actions">
                  {cards && (
                    <span className="card-state">
                      {due && status !== 'new' ? 'Due now' : status}
                    </span>
                  )}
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
                    {cards && 'Practice'} <ArrowRight />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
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
