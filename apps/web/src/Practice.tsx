import { TileArt } from './Games.tsx';
import { Pip, RecallField, Stars } from './Recall.tsx';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  CircleX,
  Focus,
  Keyboard,
  Layers,
  Link2,
  LockKeyhole,
  Puzzle,
  RotateCcw,
  Undo2,
  WholeWord,
  X,
} from 'lucide-react';
import {
  checkAnswer,
  formatInterval,
  getWordSRS,
  activePracticeStats,
  type RevisitRow,
  XP_PER_CORRECT,
  type learningProgress,
  type Drill,
  type PracticeRound,
  type PracticeSession,
  type SavedWord,
} from '@gloss/core';
import { goalReviewWords, recordPractice, type Library } from './library.ts';
import { Modal } from './Dialogs.tsx';
import { RevisitList, RevisitRecap } from './Revisit.tsx';
import { SpellingFeedback } from './SpellingFeedback.tsx';
import { Bolt, Fire, Medal, TargetArt } from './Artwork.tsx';
import './practice.css';

type Progress = ReturnType<typeof learningProgress>;
type Start = (mode: PracticeSession['mode'], pool?: SavedWord[]) => void;

const modeTitle = { daily: 'Daily session', typing: 'Typing recall', builder: 'Sentence builder' };

const titles = {
  meaning: { label: 'Meaning', title: 'What does this word mean?', Icon: BookOpen },
  word: { label: 'Recognition', title: 'Which word fits this definition?', Icon: Focus },
  context: { label: 'Recall', title: 'Which word fits?', Icon: WholeWord },
  typing: { label: 'Typing recall', title: 'Which word is it?', Icon: Keyboard },
  builder: { label: 'Sentence builder', title: 'Rebuild the sentence', Icon: Puzzle },
  phrase: { label: 'Word pairs', title: 'Which word completes the phrase?', Icon: Link2 },
  form: { label: 'Word forms', title: 'Choose the right form', Icon: Layers },
};

interface RevisitProps {
  revisit: RevisitRow[];
  onRevisit: (rows: RevisitRow[]) => void;
}

export function PracticeHistory({
  sessions,
  revisit,
  onClose,
  onRevisit,
  error,
}: RevisitProps & {
  sessions: PracticeSession[];
  onClose: () => void;
  error: string;
}) {
  return (
    <Modal title="Practice history" onClose={onClose}>
      <div className="session-history">
        <p>
          <LockKeyhole /> Practice history is encrypted.
        </p>
        {error && <p role="alert">{error}</p>}
        {!sessions.length ? (
          <p>Complete an exercise to see your scores and the words that need more practice.</p>
        ) : (
          <>
            <h3>Words to revisit</h3>
            {revisit.length ? (
              <RevisitList rows={revisit} onRevisit={onRevisit} />
            ) : (
              <p>No recent misses left to revisit.</p>
            )}
            <h3>Recent sessions</h3>
            <ul>
              {sessions.map((session) => {
                const right = session.attempts.filter((a) => a.correct).length;
                return (
                  <li key={session.id}>
                    <div>
                      <strong>
                        {session.mode === 'daily' &&
                        session.completedAt &&
                        session.attempts.length < 8
                          ? 'Word practice'
                          : modeTitle[session.mode]}
                        {!session.completedAt ? ' · Partial' : ''}
                      </strong>
                      <small>
                        {new Date(session.startedAt).toLocaleString(undefined, {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </small>
                    </div>
                    <span>
                      {right} / {session.attempts.length} correct
                      <small>+{right * XP_PER_CORRECT} XP</small>
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </Modal>
  );
}

function Summary({
  challenge,
  session,
  revisit,
  onRevisit,
  progress,
  initialLevel,
  words,
  onClose,
  start,
}: RevisitProps & {
  challenge?: { earned: number; goal: number };
  session: PracticeSession;
  progress: Progress;
  initialLevel: number;
  words: SavedWord[];
  onClose: () => void;
  start: Start;
}) {
  const rows = activePracticeStats([session], words);
  const misses = revisit.filter(
    (row) => row.drills.length && rows.some((r) => r.item.word === row.item.word && r.misses),
  );
  const right = session.attempts.filter((a) => a.correct).length;
  const first = session.attempts.filter((a) => !a.retry);
  const recovered = session.attempts.filter((a) => a.correct && a.retry).length;
  const mastered = rows.filter((r) => r.item.srs?.status === 'mastered').length;
  const levelUp = progress.level > initialLevel;
  const extra = goalReviewWords(words, progress.remaining);
  return (
    <div className="session-summary">
      {challenge ? (
        <div className="recall-finish">
          <Pip mood={right === rows.length ? 'happy' : 'ready'} />
          <Stars earned={right + challenge.earned} goal={challenge.goal} />
        </div>
      ) : (
        <div className="finish-mark" aria-hidden="true">
          <Medal />
          <i />
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
      )}
      <h2
        tabIndex={-1}
        ref={(node) => {
          node?.focus({ preventScroll: true });
        }}
      >
        {challenge
          ? right === rows.length
            ? 'Daily recall complete!'
            : 'Good practice. Keep going!'
          : 'Session complete'}
      </h2>
      <p>
        {right} of {session.attempts.length} correct · {rows.length}{' '}
        {rows.length === 1 ? 'word' : 'words'} practiced
        {mastered > 0 && ` · ${mastered} mastered`}
      </p>
      <div className="score-line">
        <div className="xp-total">
          <strong>
            <Bolt />+{right * XP_PER_CORRECT}
          </strong>
          XP earned
        </div>
        <div>
          <strong>
            <TargetArt />
            {Math.round((first.filter((a) => a.correct).length * 100) / first.length)}%
          </strong>
          First try
        </div>
        <div>
          <strong>
            <Fire />
            {progress.streak}
          </strong>
          Day streak
        </div>
      </div>
      <div className="progress-note">
        <strong>
          {levelUp
            ? `Level ${progress.level} unlocked!`
            : progress.remaining
              ? `${progress.remaining} more ${progress.remaining === 1 ? 'review' : 'reviews'} to reach your goal`
              : 'Daily goal reached!'}
        </strong>
        <p>
          {levelUp
            ? `${progress.xp} XP earned so far`
            : `${progress.xpToNext} XP to level ${progress.level + 1}`}
          {!!recovered && ` · ${recovered} correct on retry`}
        </p>
      </div>
      <ul className="session-results">
        {rows.map((row) => (
          <li key={row.word}>
            {row.misses ? <RotateCcw aria-label="Missed" /> : <CheckCircle2 aria-label="Correct" />}
            <strong>{row.word}</strong>
            <span>
              {row.misses
                ? row.recovered === row.misses
                  ? 'Recovered'
                  : 'Revisit'
                : getWordSRS(row.item).status}
            </span>
            <small>In {formatInterval(getWordSRS(row.item).interval)}</small>
          </li>
        ))}
      </ul>
      <div className="finish-actions">
        {misses.length > 0 && (
          <button className="btn" onClick={() => onRevisit(misses)}>
            Practice missed words
          </button>
        )}
        {extra.length > 0 && (
          <button className="btn primary" onClick={() => start('typing', extra)}>
            Finish daily goal <ArrowRight />
          </button>
        )}
        <button className={extra.length ? 'btn' : 'btn primary'} onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  );
}

function Prompt({ drill, answered }: { drill: Drill; answered: boolean }) {
  const { label, title, Icon } = titles[drill.kind];
  const wordPrompt = drill.kind === 'meaning' || drill.kind === 'builder';
  return (
    <>
      <div className="drill-label">
        <Icon />
        {label}
        {drill.retry && <span>Retry</span>}
        {drill.source && <span>{drill.source === 'reading' ? 'Saved sentence' : 'Example'}</span>}
      </div>
      <h2>{title}</h2>
      <div className={'drill-prompt' + (wordPrompt ? ' word-prompt' : '')}>
        <p>
          {drill.prompt.split('_____').map((part, i) => (
            <span key={i}>
              {i > 0 &&
                (answered ? (
                  <mark>{drill.answer}</mark>
                ) : (
                  <span className="blank" aria-label="blank">
                    _____
                  </span>
                ))}
              {part}
            </span>
          ))}
        </p>
        {drill.hint && <small>{drill.hint}</small>}
        {drill.partOfSpeech && !drill.hint && !['phrase', 'builder'].includes(drill.kind) && (
          <em>{drill.partOfSpeech}</em>
        )}
      </div>
    </>
  );
}

export function Builder({
  tiles,
  picked,
  setPicked,
  disabled,
}: {
  tiles: string[];
  picked: number[];
  setPicked: (picked: number[]) => void;
  disabled: boolean;
}) {
  return (
    <div className="builder">
      <div className="tile-controls">
        <span aria-live="polite">
          {picked.length} / {tiles.length} placed
        </span>
        <button
          className="reset-tiles"
          type="button"
          disabled={disabled || !picked.length}
          onClick={() => setPicked(picked.slice(0, -1))}
        >
          <Undo2 />
          Undo
        </button>
        <button
          className="reset-tiles"
          type="button"
          onClick={() => setPicked([])}
          disabled={disabled || !picked.length}
        >
          <RotateCcw />
          Start over
        </button>
      </div>
      <div className="sentence-line" role="group" aria-label="Your sentence">
        {!picked.length && <p>Choose tiles in order</p>}
        {picked.map((i) => (
          <button
            type="button"
            disabled={disabled}
            key={i}
            onClick={() => setPicked(picked.filter((n) => n !== i))}
          >
            {tiles[i]}
          </button>
        ))}
      </div>
      <div className="tile-bank" role="group" aria-label="Word bank">
        {tiles.map((word, i) => (
          <button
            type="button"
            key={i}
            disabled={disabled || picked.includes(i)}
            className={picked.includes(i) ? 'used' : ''}
            onClick={() => setPicked([...picked, i])}
          >
            {word}
          </button>
        ))}
      </div>
    </div>
  );
}

interface Props extends RevisitProps {
  initial: PracticeRound;
  initialGuess?: string;
  startingLevel?: number;
  targeted?: boolean;
  challenge?: { earned: number; goal: number };
  progress: Progress;
  words: SavedWord[];
  start: Start;
  onClose: () => void;
  onUpdate: (library: Library, sessions: PracticeSession[]) => void;
  startError: string;
}

export function Practice({
  initialGuess,
  startingLevel,
  challenge,
  initial,
  targeted,
  revisit,
  onRevisit,
  words,
  progress,
  onClose,
  onUpdate,
  start,
  startError,
}: Props) {
  const [initialLevel] = useState(startingLevel ?? progress.level);
  const [originalWords] = useState(words);
  const dialog = useRef<HTMLDialogElement>(null);
  const entry = useRef<HTMLInputElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const questionArea = useRef<HTMLElement>(null);
  const [round, setRound] = useState(initial);
  const [selected, setSelected] = useState(initialGuess ?? '');
  const [picked, setPicked] = useState<number[]>([]);
  const [feedback, setFeedback] = useState<boolean | undefined>(
    initialGuess === undefined ? undefined : initial.session.attempts.at(-1)?.correct,
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const { session, questions } = round;
  const answered = feedback !== undefined;
  const count = session.attempts.length;
  const earned = session.attempts.filter((a) => a.correct).length * XP_PER_CORRECT;
  const combo = session.attempts.reduce((run, a) => (a.correct ? run + 1 : 0), 0);
  const index = answered ? count - 1 : count;
  const drill = questions[index];
  const typing = drill?.kind === 'typing' || drill?.kind === 'context';
  const builder = drill?.kind === 'builder';
  const input = builder ? picked.map((i) => drill.choices[i]).join(' ') : selected;
  const ready = builder ? picked.length === drill.choices.length : !!input.trim();
  const title = challenge ? 'Daily recall' : targeted ? 'Missed words' : modeTitle[session.mode];
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    if (answered) {
      next.current?.focus();
      next.current?.scrollIntoView({ block: 'nearest' });
    } else {
      dialog.current?.scrollTo(0, 0);
      (entry.current ?? questionArea.current)?.focus({ preventScroll: true });
    }
  }, [answered, index]);

  async function answer(value: string) {
    if (saving.current || answered || !drill) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      const target = originalWords.find((item) => item.word === drill.word);
      if (!target) throw new Error('This word changed. Reopen practice to try again.');
      const result = await recordPractice(round, value, target);
      onUpdate(result.library, result.sessions);
      if (typing) setSelected(value.trim());
      setRound(result.round);
      setFeedback(result.correct);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your answer. Try again.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  function advance() {
    setFeedback(undefined);
    setSelected('');
    setPicked([]);
  }
  function shortcuts(event: KeyboardEvent<HTMLDialogElement>) {
    if (
      !drill ||
      answered ||
      busy ||
      typing ||
      builder ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey
    )
      return;
    const choice = drill.choices[Number(event.key) - 1];
    if (choice) {
      event.preventDefault();
      setSelected(choice);
    }
    if (event.key === 'Enter' && event.target === questionArea.current && ready) {
      event.preventDefault();
      void answer(input);
    }
  }

  return (
    <dialog
      className={
        targeted
          ? 'practice targeted'
          : challenge
            ? 'practice recall-game'
            : session.mode === 'builder'
              ? 'practice building'
              : 'practice'
      }
      ref={dialog}
      aria-label={title}
      onKeyDown={shortcuts}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="practice-inner">
        <header className="practice-header">
          <div>
            <img src="./favicon.svg" alt="" width="32" height="32" />
            {title}
          </div>
          <progress
            aria-label={challenge ? 'Daily recall stars' : 'Exercises completed'}
            value={challenge ? challenge.earned + earned / XP_PER_CORRECT : count}
            max={challenge ? challenge.goal : questions.length}
          />
          {challenge ? (
            <Stars earned={challenge.earned + earned / XP_PER_CORRECT} goal={challenge.goal} />
          ) : (
            <span>
              {Math.min(index + 1, questions.length)} / {questions.length}
            </span>
          )}
          <strong className="session-xp" key={earned}>
            <Bolt />
            {earned} XP
          </strong>
          <button
            type="button"
            className="btn icon"
            aria-label="Exit practice"
            disabled={busy}
            onClick={onClose}
            title="Exit practice. Completed exercises are saved."
          >
            <X />
          </button>
        </header>
        {drill ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (answered) advance();
              else if (ready) void answer(input);
            }}
          >
            <section
              className={'exercise' + (answered ? (feedback ? ' is-right' : ' is-wrong') : '')}
              key={index}
              ref={questionArea}
              tabIndex={-1}
              aria-label={'Exercise ' + (index + 1)}
            >
              {typing ? (
                <div className="game-clue">
                  <Pip
                    key={String(feedback)}
                    mood={
                      answered ? (feedback ? 'happy' : 'retry') : selected ? 'thinking' : 'ready'
                    }
                  />
                  <div>
                    <div className="drill-label">
                      {drill.retry
                        ? 'Retry'
                        : drill.kind === 'context'
                          ? 'Fill the gap'
                          : 'Guess the word'}
                      {drill.partOfSpeech && <span>{drill.partOfSpeech}</span>}
                    </div>
                    <div className="drill-prompt">
                      <p>{drill.prompt}</p>
                    </div>
                    {drill.hint && <small>{drill.hint}</small>}
                  </div>
                </div>
              ) : builder && session.mode === 'builder' ? (
                <div className="build-heading">
                  {answered ? <Pip mood={feedback ? 'happy' : 'retry'} /> : <TileArt />}
                  <div>
                    <div className="drill-label">
                      {drill.retry
                        ? 'Retry'
                        : drill.source === 'reading'
                          ? 'Saved sentence'
                          : 'Example sentence'}
                    </div>
                    <h2>
                      Build a sentence with <em>{drill.word}</em>
                    </h2>
                  </div>
                </div>
              ) : (
                <Prompt drill={drill} answered={answered} />
              )}
              {typing ? (
                <RecallField
                  label="Your answer"
                  entry={entry}
                  value={selected}
                  update={setSelected}
                  expected={drill.answer}
                  disabled={busy || answered}
                  feedback={feedback}
                />
              ) : builder && answered && !picked.length ? (
                <p className="builder-definition">
                  {words.find((word) => word.word === drill.word)?.definition}
                </p>
              ) : builder ? (
                <Builder
                  tiles={drill.choices}
                  picked={picked}
                  setPicked={setPicked}
                  disabled={busy || answered}
                />
              ) : (
                <div className="choices">
                  {drill.choices.map((choice, i) => (
                    <button
                      type="button"
                      key={choice}
                      aria-keyshortcuts={String(i + 1)}
                      aria-pressed={choice === selected}
                      onClick={() => setSelected(choice)}
                      disabled={busy || answered}
                      className={
                        answered
                          ? checkAnswer(drill, choice)
                            ? 'right'
                            : choice === selected
                              ? 'wrong'
                              : ''
                          : ''
                      }
                    >
                      <kbd>{i + 1}</kbd>
                      <span>{choice}</span>
                      {answered && checkAnswer(drill, choice) && <Check />}
                    </button>
                  ))}
                </div>
              )}
              {error && <p role="alert">{error}</p>}
            </section>
            <footer
              className={'answer-strip' + (answered ? (feedback ? ' success' : ' missed') : '')}
            >
              <div>
                {answered ? (
                  <div className="answer-note" role="status">
                    {feedback ? <CheckCircle2 /> : <CircleX />}
                    <div>
                      <strong>
                        {feedback
                          ? drill.retry
                            ? 'Got it on the retry'
                            : challenge
                              ? 'You recalled it!'
                              : builder
                                ? 'Correct sentence!'
                                : 'Correct'
                          : drill.retry
                            ? 'Keep practicing'
                            : 'You’ll see this one again'}
                        {feedback && (
                          <span className="earned-xp">
                            <Bolt />+{XP_PER_CORRECT} XP
                          </span>
                        )}
                        {feedback && combo >= 2 && <span className="combo">{combo} in a row!</span>}
                      </strong>
                      {typing && !feedback && selected ? (
                        <SpellingFeedback typed={selected} expected={drill.answer} />
                      ) : (
                        <p>{drill.answer}</p>
                      )}
                      {challenge && feedback && progress.todayReviewed === 1 && (
                        <p className="game-milestone">
                          {progress.streak > 1
                            ? progress.streak + ' days in a row!'
                            : 'You started a streak!'}
                        </p>
                      )}
                      {drill.tip && <p>{drill.tip}</p>}
                    </div>
                  </div>
                ) : (
                  <button
                    className="skip"
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      void answer('');
                    }}
                  >
                    I don’t know
                  </button>
                )}
                <button
                  ref={next}
                  type="submit"
                  className="btn primary"
                  disabled={busy || (!answered && !ready)}
                >
                  {busy
                    ? 'Saving…'
                    : answered
                      ? session.completedAt
                        ? 'See results'
                        : 'Continue'
                      : 'Check answer'}
                  {answered && <ArrowRight />}
                </button>
              </div>
            </footer>
          </form>
        ) : targeted ? (
          <RevisitRecap
            session={session}
            words={words}
            revisit={revisit}
            onRevisit={onRevisit}
            onClose={onClose}
          />
        ) : (
          <Summary
            challenge={challenge}
            revisit={revisit}
            onRevisit={onRevisit}
            words={words}
            progress={progress}
            initialLevel={initialLevel}
            session={session}
            onClose={onClose}
            start={start}
          />
        )}
        {!drill && startError && <p role="alert">{startError}</p>}
      </div>
    </dialog>
  );
}
