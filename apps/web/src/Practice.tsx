import { UserError, userMessage } from '@gloss/core/errors';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowRight, Check, CheckCircle2, CircleX, LockKeyhole } from 'lucide-react';
import {
  attemptXp,
  buildContextCloze,
  checkAnswer,
  describeInterval,
  practiceKey,
  type RevisitRow,
  type learningProgress,
  type Drill,
  type PracticeRound,
  type PracticeSession,
  type SavedWord,
  type XpLine,
} from '@gloss/core';
import { goalReviewWords, recordPractice, type Library } from './library.ts';
import { Builder } from './Builder.tsx';
import { Modal } from './Dialogs.tsx';
import { GameFrame, Gains, type Mark } from './GameFrame.tsx';
import { RecallField, Stars } from './Recall.tsx';
import { Pip } from '../../../packages/mascot/src/Pip.tsx';
import { RevisitList, RevisitRecap } from './Revisit.tsx';
import { RoundSummary } from './RoundSummary.tsx';
import { Speak } from './Speak.tsx';
import { SpellingFeedback } from './SpellingFeedback.tsx';
import { play } from './sound.ts';

type Progress = ReturnType<typeof learningProgress>;
type Start = (mode: PracticeSession['mode'], pool?: SavedWord[]) => void;

const modeTitle = {
  daily: 'Daily session',
  typing: 'Typing recall',
  builder: 'Sentence builder',
  cards: 'Flashcards',
  match: 'Match',
};

const titles: Record<Drill['kind'], string> = {
  meaning: 'What does this word mean?',
  word: 'Which word fits this definition?',
  context: 'Which word fits?',
  typing: 'Which word is it?',
  builder: 'Rebuild the sentence',
  phrase: 'Which word completes the phrase?',
  form: 'Choose the right form',
  card: 'Do you remember it?',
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
                const xp = session.attempts.reduce((sum, a) => sum + attemptXp(a), 0);
                return (
                  <li key={session.id}>
                    <div>
                      <strong>
                        {session.mode === 'daily' &&
                        session.completedAt &&
                        session.attempts.length < 8
                          ? 'Word practice'
                          : modeTitle[session.mode]}
                        {!session.completedAt ? ', partial' : ''}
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
                      <small>+{xp} XP</small>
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

function Prompt({ drill, answered }: { drill: Drill; answered: boolean }) {
  const title = titles[drill.kind];
  const wordPrompt = drill.kind === 'meaning';
  return (
    <>
      <h2 className="drill-title">
        {title}
        {drill.retry && <span>Second try</span>}
      </h2>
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
        {drill.partOfSpeech && !drill.hint && drill.kind !== 'phrase' && (
          <em>{drill.partOfSpeech}</em>
        )}
      </div>
    </>
  );
}

// Tell the learner what they actually picked, not only that it was wrong.
function mixUp(drill: Drill, choice: string, words: SavedWord[]) {
  if (drill.kind === 'meaning') {
    const other = words.find((w) => w.definition === choice);
    return other && 'That is the meaning of “' + other.word + '”.';
  }
  if (drill.kind === 'word') {
    const other = words.find((w) => w.word === choice);
    return other && '“' + other.word + '” means: ' + other.definition;
  }
}

interface Props extends RevisitProps {
  initial: PracticeRound;
  initialGuess?: string;
  initialGains?: XpLine[];
  startingProgress?: Progress;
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
  initialGains,
  startingProgress,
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
  const [startProgress] = useState(startingProgress ?? progress);
  const [originalWords] = useState(words);
  const dialog = useRef<HTMLDialogElement>(null);
  const entry = useRef<HTMLInputElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const questionArea = useRef<HTMLElement>(null);
  const shownAt = useRef(0);
  const hinted = useRef(false);
  const [round, setRound] = useState(initial);
  const [selected, setSelected] = useState(initialGuess ?? '');
  const [picked, setPicked] = useState<number[]>([]);
  const [gains, setGains] = useState<XpLine[]>(initialGains ?? []);
  const [latest, setLatest] = useState<XpLine[]>(initialGains ?? []);
  const [feedback, setFeedback] = useState<boolean | undefined>(
    initialGuess === undefined ? undefined : initial.session.attempts.at(-1)?.correct,
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const { session, questions } = round;
  const answered = feedback !== undefined;
  const count = session.attempts.length;
  const right = session.attempts.filter((a) => a.correct).length;
  const earned = session.attempts.reduce((sum, a) => sum + attemptXp(a), 0);
  const run = count - 1 - session.attempts.findLastIndex((a) => !a.correct || a.retry);
  const index = answered ? count - 1 : count;
  const drill = questions[index];
  const typing = drill?.kind === 'typing' || drill?.kind === 'context';
  const builder = drill?.kind === 'builder';
  const input = builder ? picked.map((i) => drill.choices[i]).join(' ') : selected;
  const ready = builder
    ? picked.length === drill.choices.length - (drill.decoys ?? 0)
    : !!input.trim();
  const title = challenge ? 'Daily recall' : targeted ? 'Missed words' : modeTitle[session.mode];
  const theme = challenge
    ? 'recall'
    : session.mode === 'builder' || session.mode === 'typing'
      ? session.mode
      : 'daily';
  const marks = questions.map((q, i): Mark => {
    const attempt = session.attempts[i];
    if (!attempt) return i === index ? 'now' : 'next';
    return attempt.correct ? (q.retry ? 'retry' : 'right') : 'missed';
  });

  useEffect(() => {
    if (answered) {
      next.current?.focus({ preventScroll: true });
      return;
    }
    shownAt.current = performance.now();
    hinted.current = false;
    dialog.current?.scrollTo(0, 0);
    const area = questionArea.current;
    (entry.current ?? area?.querySelector<HTMLElement>('.builder') ?? area)?.focus({
      preventScroll: true,
    });
  }, [answered, index]);

  async function answer(value: string) {
    if (saving.current || answered || !drill) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      const target = originalWords.find((item) => item.word === drill.word);
      if (!target) throw new UserError('This word changed. Reopen practice to try again.');
      const result = await recordPractice(round, value, target, {
        ms: performance.now() - shownAt.current,
        hint: hinted.current,
      });
      onUpdate(result.library, result.sessions);
      if (typing || !value) setSelected(value.trim());
      setRound(result.round);
      setLatest(result.xp);
      setGains((lines) => [...lines, ...result.xp]);
      setFeedback(result.correct);
      play(result.correct ? 'right' : 'wrong', result.correct && !drill.retry ? run + 1 : 1);
    } catch (cause) {
      setError(userMessage(cause, 'Could not save your answer. Try again.'));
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
      play('tap');
      setSelected(choice);
    }
    if (event.key === 'Enter' && event.target === questionArea.current && ready) {
      event.preventDefault();
      void answer(input);
    }
  }

  const word = drill && words.find((w) => practiceKey(w.word) === practiceKey(drill.word));
  const was = originalWords.find((w) => w.word === word?.word)?.srs?.interval ?? 0;
  const interval = word?.srs?.interval ?? 0;
  // Only the first answer about a word can move its review date.
  const grew = feedback && !drill?.retry && interval > was;
  const misses = revisit.filter(
    (row) =>
      row.drills.length &&
      session.attempts.some((a) => !a.correct && practiceKey(a.word) === practiceKey(row.word)),
  );
  const extra = goalReviewWords(words, progress.remaining);

  return (
    <GameFrame
      dialog={dialog}
      progress={progress}
      title={title}
      theme={theme}
      marks={marks}
      count={Math.min(index + 1, questions.length) + ' of ' + questions.length}
      xp={earned}
      run={run}
      busy={busy}
      onClose={onClose}
      onKeyDown={shortcuts}
      status={challenge && <Stars earned={challenge.earned + right} goal={challenge.goal} />}
    >
      {drill ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (answered) advance();
            else if (ready) void answer(input);
          }}
        >
          <section
            className="exercise"
            data-kind={drill.kind}
            data-result={answered ? (feedback ? 'right' : 'wrong') : undefined}
            key={index}
            ref={questionArea}
            tabIndex={-1}
            aria-label={'Exercise ' + (index + 1)}
          >
            {typing ? (
              <div className="game-clue">
                <Pip
                  key={String(feedback)}
                  mood={answered ? (feedback ? 'happy' : 'retry') : selected ? 'thinking' : 'ready'}
                />
                <div>
                  <h2 className="drill-title">
                    {drill.kind === 'context' ? 'Fill the gap' : 'Which word is it?'}
                    {drill.retry && <span>Second try</span>}
                  </h2>
                  <div className="drill-prompt">
                    <p>{drill.prompt}</p>
                    {drill.hint && <small>{drill.hint}</small>}
                    {drill.partOfSpeech && !drill.hint && <em>{drill.partOfSpeech}</em>}
                  </div>
                </div>
              </div>
            ) : builder ? (
              <div className="build-heading">
                <h2 className="drill-title">
                  Rebuild the sentence with “{drill.word}”{drill.retry && <span>Second try</span>}
                </h2>
                <p>{word && (buildContextCloze(word.word, word.definition) ?? word.definition)}</p>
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
                onHint={() => (hinted.current = true)}
              />
            ) : builder ? (
              answered && feedback ? (
                <div className="printed">
                  <p>{drill.answer}</p>
                  <div>
                    <Speak text={drill.answer} label="Hear the sentence" />
                    {drill.source === 'reading' && word?.sourceTitle && (
                      <small>From {word.sourceTitle}</small>
                    )}
                  </div>
                </div>
              ) : (
                <Builder
                  tiles={drill.choices}
                  picked={picked}
                  setPicked={setPicked}
                  disabled={busy || answered}
                  decoys={drill.decoys}
                  answer={answered ? drill.answer : undefined}
                />
              )
            ) : (
              <div className="choices" data-short={drill.choices.every((c) => c.length < 24)}>
                {drill.choices.map((choice, i) => (
                  <button
                    type="button"
                    key={choice}
                    aria-keyshortcuts={String(i + 1)}
                    aria-pressed={choice === selected}
                    onClick={() => {
                      play('tap');
                      setSelected(choice);
                    }}
                    disabled={busy || answered}
                    data-judge={
                      answered
                        ? checkAnswer(drill, choice)
                          ? 'right'
                          : choice === selected
                            ? 'wrong'
                            : undefined
                        : undefined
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
            className="answer-strip"
            data-result={answered ? (feedback ? 'right' : 'wrong') : undefined}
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
                    </strong>
                    {typing && !feedback && selected ? (
                      <SpellingFeedback typed={selected} expected={drill.answer} />
                    ) : (
                      (!feedback || (!builder && !typing)) && <p>{drill.answer}</p>
                    )}
                    {!feedback && mixUp(drill, selected, words) && (
                      <p className="mix-up">{mixUp(drill, selected, words)}</p>
                    )}
                    {challenge && feedback && progress.todayReviewed === 1 && (
                      <p className="game-milestone">
                        {progress.streak > 1
                          ? progress.streak + ' days in a row!'
                          : 'You started a streak!'}
                      </p>
                    )}
                    {drill.tip && <p>{drill.tip}</p>}
                    {grew && (
                      <p className="grew">
                        {drill.word} is now good for {describeInterval(interval)}
                        {was >= 1 && ', up from ' + describeInterval(was)}.
                      </p>
                    )}
                  </div>
                  <Gains lines={latest} />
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
        <RoundSummary
          title={
            challenge
              ? challenge.earned + right >= challenge.goal
                ? 'Daily recall complete!'
                : 'Good practice. Keep going!'
              : session.attempts.every((a) => a.correct) && count >= 5
                ? 'A perfect round'
                : 'Session complete'
          }
          session={session}
          before={originalWords}
          words={words}
          gains={gains}
          progress={progress}
          start={startProgress}
          note={challenge && <Stars earned={right + challenge.earned} goal={challenge.goal} />}
        >
          {misses.length > 0 && (
            <button className="btn" onClick={() => onRevisit(misses)}>
              Practice missed words
            </button>
          )}
          {extra.length > 0 && (
            <button className="btn" onClick={() => start('typing', extra)}>
              Finish daily goal
            </button>
          )}
          <button className="btn primary" onClick={onClose}>
            Done
          </button>
        </RoundSummary>
      )}
      {!drill && startError && <p role="alert">{startError}</p>}
    </GameFrame>
  );
}
