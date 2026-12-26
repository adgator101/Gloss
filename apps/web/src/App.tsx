import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Download,
  Flame,
  HardDrive,
  History,
  Keyboard,
  Import,
  Layers,
  LockKeyhole,
  Plus,
  Search,
  Tag,
} from 'lucide-react';
import {
  computeWordStats,
  decryptPractice,
  encryptPractice,
  mergePractice,
  startPractice,
  type PracticeRound,
  type PracticeSession,
  exportSavedWords,
  getDueWords,
  getWordSRS,
  isDueForReview,
  mergeImport,
  mergeStats,
  reviewWordSRS,
  updateStatsAfterReview,
  type ExportFormat,
  type SavedWord,
  type VaultData,
} from '@gloss/core';
import { BackupDialog, type BackupAction } from '@gloss/backup-ui';
import { downloadFile, readImportFile } from '@gloss/backup-ui/files';
import { DriveControl } from './DriveControl.tsx';
import { accessLibrary, embedded, samples, type Library } from './library.ts';
import { Practice, PracticeHistory } from './Practice.tsx';
import { Modal, Review, WordEditor } from './Dialogs.tsx';

type Panel =
  | { editor: SavedWord | undefined }
  | { queue: SavedWord[] }
  | { practice: PracticeRound }
  | { history: PracticeSession[] }
  | { backup: BackupAction }
  | 'export'
  | null;
const wordKey = (item: SavedWord) => item.word.trim().toLowerCase();

export default function App() {
  const [library, setLibrary] = useState<Library>();
  const [now, setNow] = useState(Date.now);
  const [panel, setPanel] = useState<Panel>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saved, setSaved] = useState(0);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All words');
  const [tag, setTag] = useState('');
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    accessLibrary()
      .then((result) => {
        if (!alive) return;
        setLibrary(result);
        const mode = location.hash.slice(1);
        if (embedded && (mode === 'typing' || mode === 'daily')) {
          history.replaceState(null, '', location.pathname);
          void decryptPractice(result.practiceVault)
            .then((history) => {
              if (alive) setPanel({ practice: startPractice(result.savedWords, mode, history) });
            })
            .catch((error) => {
              if (alive) setError(error.message);
            });
        }
      })
      .catch((cause) => {
        if (alive) setError(cause.message);
      });
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (!embedded || panel || busy) return;
    let alive = true;
    const refresh = () =>
      void accessLibrary()
        .then((next) => {
          if (alive) setLibrary(next);
        })
        .catch(() => {
          if (alive) setError('Could not reload extension words.');
        });
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (
        area === 'local' &&
        (changes.savedWords || changes.glossLearningStats || changes.glossPracticeVault)
      )
        refresh();
    };
    chrome.storage.onChanged.addListener(changed);
    refresh();
    return () => {
      alive = false;
      chrome.storage.onChanged.removeListener(changed);
    };
  }, [panel, busy]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  function open(next: Panel) {
    setError('');
    setPanel(next);
  }
  function resetFilters() {
    setFilter('All words');
    setTag('');
    setSearch('');
  }

  if (!library)
    return (
      <main className="studio">{error ? <p role="alert">{error}</p> : 'Loading wordbook…'}</main>
    );

  const { savedWords, stats, revision, extensionSnapshot, practiceVault } = library;
  const words = savedWords.filter((item) => !item.deletedAt);
  const overview = computeWordStats(words, stats, now);
  const tags = [...new Set(words.flatMap((item) => item.tags ?? []))].sort();
  const term = search.trim().toLowerCase();
  const visible = words.filter((item) => {
    if (filter === 'Due now' && !isDueForReview(item, now)) return false;
    if (filter === 'Mastered' && getWordSRS(item, now).status !== 'mastered') return false;
    if (tag && !item.tags?.includes(tag)) return false;
    return [
      item.word,
      item.definition,
      item.contextSentence,
      item.notes,
      item.sourceTitle,
      ...(item.tags ?? []),
    ].some((text) => text?.toLowerCase().includes(term));
  });
  const empty = !words.length;
  const modal = { onClose: () => open(null), busy, error };

  async function save(data: VaultData, message = '') {
    setBusy(true);
    setError('');
    try {
      const result = await accessLibrary({
        savedWords: data.savedWords,
        stats: data.stats ?? stats,
        revision,
        extensionSnapshot,
        practiceVault: data.practice
          ? await encryptPractice(
              mergePractice(await decryptPractice(practiceVault), data.practice),
            )
          : practiceVault,
      });
      setLibrary(result);
      setSaved((value) => value + 1);
      setNow(Date.now());
      if (message) setNotice(message);
    } finally {
      setBusy(false);
    }
  }

  async function run(action: () => Promise<void>) {
    try {
      await action();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save these changes.');
      return false;
    }
  }

  function start(mode: PracticeSession['mode'], pool = words) {
    void run(async () => {
      const sessions = await decryptPractice(practiceVault);
      open({ practice: startPractice(pool, mode, sessions) });
    });
  }

  function showHistory() {
    void run(async () => open({ history: await decryptPractice(practiceVault) }));
  }

  async function restore(data: VaultData, skipped = 0) {
    const result = mergeImport(savedWords, data.savedWords);
    await save(
      {
        savedWords: result.merged,
        stats: data.stats ? mergeStats(stats, data.stats) : stats,
        practice: data.practice,
      },
      `${result.added} added · ${result.updated} updated${skipped ? ' · ' + skipped + ' skipped' : ''}`,
    );
    resetFilters();
  }

  async function importFile(selected: File) {
    setError('');
    const parsed = await readImportFile(selected);
    if (parsed.encrypted) open({ backup: { content: parsed.content } });
    else await restore({ savedWords: parsed.words }, parsed.skipped);
  }

  function exportFile(format: ExportFormat) {
    const output = exportSavedWords(words, format);
    downloadFile('gloss-wordbook.' + output.extension, output.content, output.mimeType);
    open(null);
  }

  const importButton = (
    <button
      className={empty ? 'btn primary' : 'btn'}
      disabled={busy}
      onClick={() => file.current?.click()}
    >
      <Import />
      {empty ? 'Import wordbook' : 'Import'}
    </button>
  );

  return (
    <>
      <header className="top">
        <div className="wrap">
          <div className="brand">
            <img src="./favicon.svg" alt="" width="36" height="36" />
            Gloss <span>Studio</span>
          </div>
          <DriveControl paused={!!panel || busy} saved={saved} onChange={setLibrary} />
          {!empty && (
            <div className="actions">
              {importButton}
              <button className="btn" onClick={() => open('export')}>
                <Download />
                Export
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="studio wrap">
        <input
          ref={file}
          type="file"
          hidden
          accept=".json,.csv,application/json,text/csv"
          onChange={(e) => {
            const selected = e.target.files?.[0];
            e.target.value = '';
            if (selected) void run(() => importFile(selected));
          }}
        />
        <div className="page-heading">
          <h1>Words Arsenal</h1>
          <button
            className="btn primary"
            disabled={busy}
            onClick={() => open({ editor: undefined })}
          >
            <Plus />
            Add word
          </button>
        </div>
        {!panel && error && <p role="alert">{error}</p>}
        {notice && (
          <p className="toast" role="status">
            {notice}
          </p>
        )}
        <section className="feature">
          <img className="books" src="./books.svg" alt="" />
          {empty ? (
            <div className="feature-copy">
              <h2>{embedded ? 'Save a word as you read' : 'Bring your wordbook to Studio'}</h2>
              <p>
                {embedded
                  ? 'Bookmark a definition on a page or in a subtitle. It appears here automatically. You can also import an existing wordbook.'
                  : 'Connect encrypted Drive sync or import an encrypted backup, JSON or CSV from the extension’s Words tab.'}
              </p>
              {importButton}
            </div>
          ) : (
            <div className="feature-copy">
              <div className="progress">
                <svg width="60" height="60" viewBox="0 0 40 40" aria-hidden="true">
                  <circle cx="20" cy="20" r="17" />
                  <circle
                    cx="20"
                    cy="20"
                    r="17"
                    pathLength="100"
                    strokeDasharray={`${Math.min(100, (100 * overview.todayReviewed) / stats.dailyGoal)} 100`}
                  />
                </svg>
                <div>
                  <h2>Daily practice</h2>
                  <p>
                    {overview.todayReviewed} of {stats.dailyGoal} reviews today{' '}
                    <span>
                      <Flame />
                      {overview.streak}-day streak
                    </span>
                  </p>
                </div>
              </div>
              <div className="practice-actions">
                <button className="btn primary" disabled={busy} onClick={() => start('daily')}>
                  Start daily session <ArrowRight />
                </button>
                <p>{overview.due} due · 5–10 min</p>
              </div>
              <div className="practice-links">
                <button type="button" onClick={() => start('typing')} disabled={busy}>
                  <Keyboard />
                  Typing recall
                </button>
                {overview.due > 0 && (
                  <button
                    type="button"
                    onClick={() => open({ queue: getDueWords(words, now).slice(0, 10) })}
                    disabled={busy}
                  >
                    <Layers />
                    Flashcards
                  </button>
                )}
                <button type="button" onClick={showHistory} disabled={busy}>
                  <History />
                  Practice history
                </button>
              </div>
            </div>
          )}
        </section>

        {empty ? (
          <section className="starter">
            <div className="section-heading">
              <div>
                <h2>Starter collection</h2>
                <p>Try a mixed session with five sample words.</p>
              </div>
              <button
                className="btn"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const timestamp = Date.now();
                    await restore({
                      savedWords: samples.map((item) => ({
                        ...item,
                        savedAt: timestamp,
                        updatedAt: timestamp,
                      })),
                    });
                  })
                }
              >
                <Layers />
                Add all five
              </button>
            </div>
            <div className="sample-list">
              {samples.map((sample, index) => (
                <div key={sample.word}>
                  <span>0{index + 1}</span>
                  <h3>{sample.word}</h3>
                  <em>{sample.partOfSpeech}</em>
                  <p>{sample.definition}</p>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <section className="collection">
            <div className="tools">
              <div className="tabs">
                {Object.entries({
                  'All words': overview.total,
                  'Due now': overview.due,
                  Mastered: overview.mastered,
                }).map(([label, count]) => (
                  <button
                    key={label}
                    aria-pressed={filter === label}
                    onClick={() => setFilter(label)}
                  >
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
                    value={tag}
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
                      key={wordKey(item)}
                      className="columns entry"
                      onClick={() => open({ editor: item })}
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
        )}
        <p className="footnote">
          <HardDrive />
          {embedded
            ? 'Shared with the Gloss extension in this browser.'
            : 'Saved in this browser. Keep a backup before clearing site data.'}
        </p>
      </main>

      {panel === 'export' ? (
        <Modal title="Export wordbook" onClose={modal.onClose}>
          <div className="export-options">
            <button className="btn primary" onClick={() => open({ backup: 'export' })}>
              <LockKeyhole />
              Encrypted backup
            </button>
            <p>These file formats are unencrypted.</p>
            <button className="btn" onClick={() => exportFile('json')}>
              JSON backup
            </button>
            <button className="btn" onClick={() => exportFile('csv')}>
              CSV spreadsheet
            </button>
            <button className="btn" onClick={() => exportFile('anki-tsv')}>
              Anki TSV
            </button>
          </div>
        </Modal>
      ) : (
        panel &&
        ('backup' in panel ? (
          <BackupDialog
            action={panel.backup}
            data={async () => ({
              savedWords: words,
              stats,
              ...(practiceVault ? { practice: await decryptPractice(practiceVault) } : {}),
            })}
            onRestore={restore}
            onClose={modal.onClose}
            notice="Local words stay readable in this browser. Drive encryption is managed separately."
          />
        ) : 'practice' in panel ? (
          <Practice
            key={panel.practice.session.id}
            initial={panel.practice}
            words={words}
            startError={error}
            onClose={modal.onClose}
            start={start}
            onUpdate={(next) => {
              setLibrary(next);
              setSaved((value) => value + 1);
              setNow(Date.now());
            }}
          />
        ) : 'history' in panel ? (
          <PracticeHistory
            sessions={panel.history}
            words={words}
            onClose={modal.onClose}
            start={start}
            error={error}
          />
        ) : 'queue' in panel ? (
          <Review
            {...modal}
            queue={panel.queue}
            onRate={(item, rating) =>
              run(async () => {
                const updatedAt = Date.now();
                const next = {
                  ...item,
                  updatedAt,
                  srs: reviewWordSRS(item.srs, rating, updatedAt),
                };
                await save({
                  savedWords: savedWords.map((word) =>
                    wordKey(word) === wordKey(item) ? next : word,
                  ),
                  stats: updateStatsAfterReview(stats, rating, updatedAt),
                });
              })
            }
          />
        ) : (
          <WordEditor
            {...modal}
            item={panel.editor}
            onSave={(item, remove) =>
              void run(async () => {
                if (
                  !panel.editor &&
                  words.some((existing) => wordKey(existing) === wordKey(item))
                ) {
                  throw new Error('Already in your wordbook. Select the word to edit it.');
                }
                const stamp = Date.now();
                const next = panel.editor
                  ? savedWords.map((word) =>
                      wordKey(word) !== wordKey(item)
                        ? word
                        : remove
                          ? {
                              word: item.word,
                              savedAt: item.savedAt,
                              phonetic: null,
                              partOfSpeech: '',
                              definition: 'Removed',
                              deletedAt: stamp,
                              updatedAt: stamp,
                            }
                          : item,
                    )
                  : mergeImport(savedWords, [item]).merged;
                await save({ savedWords: next }, remove ? 'Word removed.' : 'Word saved.');
                resetFilters();
                open(null);
              })
            }
          />
        ))
      )}
    </>
  );
}
