import { useState, type CSSProperties } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Layers,
  LayoutGrid,
  Library,
  Rows3,
  Search,
  Tag,
} from 'lucide-react';
import {
  describeInterval,
  getWordSRS,
  isDueForReview,
  practiceKey,
  recallChance,
  wordStage,
  type computeWordStats,
  type SavedWord,
} from '@gloss/core';
import { Book, FlatBook } from './Shelf.tsx';
import { clothFor, isDue } from './books.ts';
import { Discover, Spotlight } from './Discover.tsx';
import { SkillResults } from './WordSkills.tsx';
import type { useWordProgress } from './useWordProgress.ts';
import './wordbook.css';

const views = [
  { id: 'piles', label: 'Stack view', Icon: Layers },
  { id: 'shelf', label: 'Shelf view', Icon: Library },
  { id: 'cards', label: 'Card view', Icon: LayoutGrid },
  { id: 'list', label: 'List view', Icon: Rows3 },
] as const;

const sorts = {
  newest: 'Newest first',
  az: 'A to Z',
  strongest: 'Remembered longest',
  fading: 'Fading first',
  kind: 'Part of speech',
};
type Sort = keyof typeof sorts;

export function Wordbook({
  activity,
  onPick,
  onOpen,
  add,
  busy,
  words,
  now,
  overview,
}: {
  activity: ReturnType<typeof useWordProgress>;
  onPick: (item: SavedWord) => void;
  onOpen: (item: SavedWord) => void;
  add: (item: SavedWord) => void;
  busy: boolean;
  words: SavedWord[];
  now: number;
  overview: ReturnType<typeof computeWordStats>;
}) {
  const [view, setView] = useState<(typeof views)[number]['id']>('piles');
  const [sort, setSort] = useState<Sort>('newest');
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
  const order: Record<Sort, (a: SavedWord, b: SavedWord) => number> = {
    newest: (a, b) => b.savedAt - a.savedAt,
    az: (a, b) => a.word.localeCompare(b.word),
    strongest: (a, b) => (b.srs?.interval ?? 0) - (a.srs?.interval ?? 0),
    fading: (a, b) => (recallChance(a.srs, now) ?? 2) - (recallChance(b.srs, now) ?? 2),
    kind: (a, b) => clothFor(a).localeCompare(clothFor(b)) || a.word.localeCompare(b.word),
  };
  const visible = words
    .filter((item) => {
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
    })
    .sort(order[sort]);
  // With room to spare, every book can say what it means.
  const roomy = visible.length <= 14;
  const kinds = (['noun', 'verb', 'adjective', 'adverb', 'other'] as const)
    .map((cloth) => ({ cloth, count: words.filter((w) => clothFor(w) === cloth).length }))
    .filter((row) => row.count);

  return (
    <section className="collection">
      <div className="tools">
        <label className="search">
          <Search aria-hidden="true" />
          <input
            type="search"
            aria-label="Search words"
            placeholder="Search words, notes, sources"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {tags.length > 0 && (
          <label className="picker">
            <Tag aria-hidden="true" />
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
            <ChevronDown aria-hidden="true" />
          </label>
        )}
        <label className="picker">
          <select
            aria-label="Sort words"
            value={sort}
            onChange={(e) => setSort(e.target.value as Sort)}
          >
            {Object.entries(sorts).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden="true" />
        </label>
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
          {views.map(({ id, label, Icon }) => (
            <button
              key={id}
              aria-label={label}
              title={label}
              aria-pressed={view === id}
              onClick={() => setView(id)}
            >
              <Icon />
            </button>
          ))}
        </div>
      </div>
      {activity.error && <p role="alert">{activity.error}</p>}
      <div className="wordbook-body">
        <div>
          {!visible.length ? (
            <div className="no-match">
              <p>No words match these filters.</p>
              <button className="btn" onClick={resetFilters}>
                Clear filters
              </button>
            </div>
          ) : view === 'piles' || view === 'shelf' ? (
            <div className="card">
              {view === 'piles' ? (
                <div
                  className={roomy ? 'piles roomy' : 'piles'}
                  role="group"
                  aria-label="Your words"
                >
                  {visible.map((item) => {
                    const due = isDue(item, now);
                    const stage = wordStage(item);
                    return (
                      <span className="slot entry" key={practiceKey(item.word)}>
                        <FlatBook
                          item={item}
                          due={due}
                          reviews={activity.reviews.get(practiceKey(item.word))?.length}
                          note={
                            due
                              ? 'Review'
                              : stage === 'new'
                                ? 'New'
                                : item.srs!.interval >= 1
                                  ? describeInterval(item.srs!.interval)
                                  : 'Today'
                          }
                          disabled={busy}
                          onOpen={() => onOpen(item)}
                        />
                        {roomy && <span className="pile-meaning">{item.definition}</span>}
                      </span>
                    );
                  })}
                </div>
              ) : (
                <div className="bookcase" role="group" aria-label="Your words">
                  {visible.map((item, i) => (
                    <span
                      className="slot entry"
                      key={practiceKey(item.word)}
                      data-due={isDue(item, now) || undefined}
                      style={{ '--i': i } as CSSProperties}
                    >
                      <Book
                        item={item}
                        reviews={activity.reviews.get(practiceKey(item.word))?.length}
                        disabled={busy}
                        label={item.word + (isDue(item, now) ? ', due for review' : '')}
                        onOpen={() => onOpen(item)}
                      />
                    </span>
                  ))}
                </div>
              )}
              <div className="shelf-key">
                <ul>
                  {kinds.map(({ cloth, count }) => (
                    <li key={cloth} data-cloth={cloth}>
                      <i aria-hidden="true" />
                      {count} {cloth === 'other' ? 'other' : cloth + (count === 1 ? '' : 's')}
                    </li>
                  ))}
                </ul>
                <p>
                  {view === 'piles' ? 'Longer' : 'Taller'} books will stay in memory longer. Thicker
                  ones have had more practice.
                </p>
              </div>
            </div>
          ) : (
            <ul className={view === 'cards' ? 'word-list cards' : 'word-list'}>
              {visible.map((item) => {
                const due = isDue(item, now);
                const stage = wordStage(item);
                const chance = recallChance(item.srs, now);
                const tags = item.tags?.filter((t) => t !== 'Starter' && t !== activeTag);
                return (
                  <li className="word-row" key={practiceKey(item.word)} data-cloth={clothFor(item)}>
                    <button
                      className="entry"
                      title="Open this word"
                      disabled={busy}
                      onClick={() => onOpen(item)}
                    >
                      <span className="entry-word">
                        <strong>{item.word}</strong> <em>{item.partOfSpeech}</em>
                      </span>
                      <span className="entry-body">
                        <span className="meaning">{item.definition}</span>
                        {!!tags?.length && <span className="tags">{tags.join(', ')}</span>}
                        <SkillResults skills={activity.skills.get(practiceKey(item.word))} />
                      </span>
                    </button>
                    <div className="word-actions">
                      <span className="card-state">
                        {due
                          ? 'Due now'
                          : chance !== undefined
                            ? Math.round(chance * 100) + '% likely to recall'
                            : stage === 'new'
                              ? 'New'
                              : stage}
                      </span>
                      <button
                        className="practice-word"
                        aria-label={'Practice ' + item.word}
                        title="Practice this word"
                        disabled={busy || !activity.sessions}
                        onClick={() => onPick(item)}
                      >
                        Practice <ArrowRight />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <aside>
          <Spotlight words={words} now={now} onOpen={onOpen} />
          <Discover words={words} now={now} add={add} busy={busy} />
        </aside>
      </div>
    </section>
  );
}
