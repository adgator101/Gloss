import { LockKeyhole } from 'lucide-react';
import { BackupDialog, type BackupAction } from '@gloss/backup-ui';
import { downloadFile } from '@gloss/backup-ui/files';
import { UserError } from '@gloss/core/errors';
import {
  changeDailyGoal,
  changeStreakTarget,
  deleteWordRecord,
  exportSavedWords,
  mergeImport,
  startPractice,
  type ExportFormat,
  type learningProgress,
  type PracticeSession,
  type SavedWord,
  type VaultData,
} from '@gloss/core';
import { accounts } from '../../../packages/account/src/account.ts';
import { wordKey } from './books.ts';
import { practiceHistory, type Library } from './library.ts';
import type { useWordProgress } from './useWordProgress.ts';
import { StreakPicker } from './Medals.tsx';
import { WordHistory } from './WordHistory.tsx';
import { Practice, PracticeHistory } from './Practice.tsx';
import { Cards } from './Cards.tsx';
import { Match } from './Match.tsx';
import { GoalPicker, Modal, SentenceSetup, WordEditor } from './Dialogs.tsx';
import type { practiceActions, PracticePanel } from './practiceActions.ts';
import type { useStudyNavigation } from './useStudyNavigation.ts';

export type Panel =
  | PracticePanel
  | { kind: 'editor'; editor: SavedWord | undefined }
  | { kind: 'wordHistory'; wordHistory: string; savedAt: number }
  | { kind: 'backup'; backup: BackupAction }
  | { kind: 'goal' }
  | { kind: 'streak' }
  | { kind: 'sentence'; sentence: SavedWord[]; draft?: string; finishedWord?: PracticeSession }
  | { kind: 'export' };

interface StudioPanelProps {
  panel: Panel;
  open: (next: Panel | null) => void;
  library: Library;
  words: SavedWord[];
  progress: ReturnType<typeof learningProgress>;
  activity: ReturnType<typeof useWordProgress>;
  now: number;
  busy: boolean;
  error: string;
  run: (action: () => Promise<unknown>) => Promise<boolean>;
  save: (data: VaultData, message?: string) => Promise<Library>;
  restore: (data: VaultData) => Promise<void>;

  study: Pick<ReturnType<typeof useStudyNavigation>, 'onRemove' | 'studyWord' | 'advanceFocus'>;
  practice: ReturnType<typeof practiceActions>;
}

export function StudioPanel({
  panel,
  open,
  library,
  words,
  progress,
  activity,
  now,
  busy,
  error,
  run,
  save,
  restore,
  study,
  practice,
}: StudioPanelProps) {
  const { onRemove, studyWord, advanceFocus } = study;
  const { start, revisit, review, match, updatePractice } = practice;
  const { savedWords, stats, practiceVault } = library;
  const loadHistory = () => practiceHistory(library);
  const modal = { onClose: () => open(null), busy, error };
  function exportFile(format: ExportFormat) {
    const output = exportSavedWords(words, format);
    downloadFile('gloss-wordbook.' + output.extension, output.content, output.mimeType);
    open(null);
  }

  switch (panel.kind) {
    case 'streak':
      return (
        <StreakPicker
          {...modal}
          progress={progress}
          save={(days) =>
            void run(async () => {
              await save(
                { savedWords, stats: changeStreakTarget(stats, days) },
                days + '-day challenge saved.',
              );
              open(null);
            })
          }
        />
      );
    case 'goal':
      return (
        <GoalPicker
          {...modal}
          reviews={progress.todayReviewed}
          current={stats.dailyGoal}
          save={(dailyGoal) =>
            void run(async () => {
              await save(
                { savedWords, stats: changeDailyGoal(stats, dailyGoal) },
                'Daily goal updated.',
              );
              open(null);
            })
          }
        />
      );
    case 'sentence':
      return (
        <SentenceSetup
          {...modal}
          words={panel.sentence}
          draft={panel.draft}
          onSave={(item) =>
            void run(async () => {
              const sessions = await loadHistory();
              const round = startPractice([item], 'builder', sessions);
              await save({
                savedWords: savedWords.map((word) =>
                  wordKey(word) === wordKey(item) ? item : word,
                ),
              });
              if (panel.finishedWord) advanceFocus(panel.finishedWord);
              open({ kind: 'practice', practice: round });
            })
          }
        />
      );
    case 'export':
      return (
        <Modal title="Export wordbook" onClose={modal.onClose}>
          <div className="export-options">
            <button
              className="btn primary"
              onClick={() => open({ kind: 'backup', backup: 'export' })}
            >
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
      );
    case 'backup':
      return (
        <BackupDialog
          action={panel.backup}
          data={async () => ({
            savedWords: words,
            stats,
            ...(library.account || practiceVault ? { practice: await loadHistory() } : {}),
          })}
          onRestore={restore}
          onClose={modal.onClose}
          notice={
            accounts
              ? 'This file is separate from your account. Keep the backup passphrase safe.'
              : 'Local words stay readable in this browser. Drive encryption is managed separately.'
          }
        />
      );
    case 'practice':
      return (
        <Practice
          key={panel.practice.session.id}
          initial={panel.practice}
          targeted={panel.targeted}
          challenge={panel.challenge}
          initialGuess={panel.initialGuess}
          initialGains={panel.initialGains}
          startingProgress={panel.startingProgress}
          revisit={activity.revisit}
          onRevisit={revisit}
          progress={progress}
          words={words}
          startError={error}
          onClose={modal.onClose}
          start={start}
          onUpdate={updatePractice}
        />
      );
    case 'wordHistory':
      return (
        <WordHistory
          onRevisit={revisit}
          onEdit={(editor) => open({ kind: 'editor', editor })}
          addSentence={(item) => open({ kind: 'sentence', sentence: [item] })}
          item={words.find((w) => wordKey(w) === panel.wordHistory && w.savedAt === panel.savedAt)}
          activity={activity}
          now={now}
          onClose={modal.onClose}
          onPick={(item) => {
            open(null);
            studyWord(item);
          }}
        />
      );
    case 'history':
      return (
        <PracticeHistory
          sessions={panel.history}
          revisit={activity.revisit}
          onClose={modal.onClose}
          onRevisit={revisit}
          error={error}
        />
      );
    case 'queue':
      return (
        <Cards
          key={panel.id}
          queue={panel.queue}
          words={words}
          progress={progress}
          onClose={modal.onClose}
          onUpdate={updatePractice}
          again={review}
        />
      );
    case 'match':
      return (
        <Match
          key={panel.match.session.id}
          round={panel.match}
          words={words}
          progress={progress}
          best={activity.records.match?.ms}
          onClose={modal.onClose}
          onUpdate={updatePractice}
          again={match}
        />
      );
    case 'editor':
      return (
        <WordEditor
          {...modal}
          item={panel.editor}
          onSave={(item, remove) =>
            void run(async () => {
              if (!panel.editor && words.some((existing) => wordKey(existing) === wordKey(item))) {
                throw new UserError('Already in your wordbook. Select the word to edit it.');
              }
              const replacement = remove ? deleteWordRecord(item, Date.now()) : item;
              const next = panel.editor
                ? savedWords.map((word) => (wordKey(word) === wordKey(item) ? replacement : word))
                : mergeImport(savedWords, [item]).merged;
              await save({ savedWords: next }, remove ? 'Word removed.' : 'Word saved.');

              if (remove) onRemove(item);
              open(null);
            })
          }
        />
      );
  }
}
