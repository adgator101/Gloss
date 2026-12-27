import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CircleCheck,
  Clock3,
  PencilLine,
  Play,
  RotateCcw,
  Volume2,
} from 'lucide-react';
import {
  buildContextCloze,
  drillSkill,
  focusWord,
  practiceKey,
  startWordPractice,
  studyDay,
  XP_PER_CORRECT,
  type Drill,
  type learningProgress,
  type PracticeRound,
  type PracticeSession,
  type SavedWord,
  type WordProgress,
} from '@gloss/core';
import { samples } from './library.ts';
import { Builder } from './Practice.tsx';
import { WordSteps } from './WordSkills.tsx';
import { SpellingFeedback } from './SpellingFeedback.tsx';
import type { useWordProgress } from './useWordProgress.ts';
import './focus.css';

interface FocusProps {
  word?: SavedWord;
  caughtUp?: boolean;
  focus?: { last: boolean; advance: (session: PracticeSession) => void };
  words: SavedWord[];
  now: number;
  busy: boolean;
  progress: ReturnType<typeof learningProgress>;
  activity: ReturnType<typeof useWordProgress>;
  startDaily: () => void;
  edit: (item: SavedWord) => void;
  addSentence: (item: SavedWord, draft?: string, finishedWord?: PracticeSession) => void;
  saveStarter: () => void;
  onAnswer: (round: PracticeRound, answer: string, item: SavedWord) => Promise<PracticeRound>;
  onPick: (item: SavedWord) => void;
}

export function Sentence({ word, text }: { word: string; text: string }) {
  const sentence = text.trim();
  const at = sentence.includes('_____')
    ? -1
    : (buildContextCloze(word, sentence)?.indexOf('_____') ?? -1);
  return (
    <blockquote>
      “
      {at < 0 ? (
        sentence
      ) : (
        <>
          {sentence.slice(0, at)}
          <mark>{sentence.slice(at, at + word.length)}</mark>
          {sentence.slice(at + word.length)}
        </>
      )}
      ”
    </blockquote>
  );
}

// Do not hand a saved word to a network speech service.
function LocalAudio({ word }: { word: string }) {
  const [voice, setVoice] = useState<SpeechSynthesisVoice>();
  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const refresh = () =>
      setVoice(speechSynthesis.getVoices().find((v) => v.localService && /^en\b/i.test(v.lang)));
    refresh();
    speechSynthesis.addEventListener('voiceschanged', refresh);
    return () => speechSynthesis.removeEventListener('voiceschanged', refresh);
  }, []);
  if (!voice) return null;
  return (
    <button
      className="local-audio"
      type="button"
      aria-label="Hear pronunciation"
      title="Listen on this device"
      onClick={() => {
        const speech = new SpeechSynthesisUtterance(word);
        speech.voice = voice;
        speech.lang = voice.lang;
        speech.rate = 0.9;
        speechSynthesis.cancel();
        speechSynthesis.speak(speech);
      }}
    >
      <Volume2 />
    </button>
  );
}

function Headword({ item }: { item: SavedWord }) {
  const length = Array.from(item.word).length;
  return (
    <>
      <h2 className="headword" data-size={length > 18 ? 'long' : length > 10 ? 'medium' : 'short'}>
        {item.word}
        <svg aria-hidden="true" viewBox="0 0 510 34" preserveAspectRatio="none">
          <path
            d="M8 26Q155 -1 502 13"
            stroke="currentColor"
            fill="none"
            strokeWidth="13"
            strokeLinecap="round"
          />
          <path
            d="M3 28Q202-4 499 10"
            stroke="#f5b644"
            strokeWidth="3"
            fill="none"
            strokeLinecap="round"
          />
        </svg>
      </h2>
      <div className="word-sound">
        {item.partOfSpeech && <em>{item.partOfSpeech}</em>}
        {item.phonetic && <span>{item.phonetic}</span>}
        <LocalAudio word={item.word} />
      </div>
    </>
  );
}

function Reading({ item, edit }: { item: SavedWord; edit: () => void }) {
  const line = item.contextSentence || item.example;
  const label = item.contextSentence
    ? item.sourceTitle || 'Saved sentence'
    : item.example
      ? 'Example'
      : 'From your wordbook';
  return (
    <>
      <div className="word-origin">
        <BookOpen />
        <span>{label}</span>
        <button type="button" className="edit-active" onClick={edit}>
          <PencilLine /> Edit word
        </button>
      </div>
      <Headword item={item} />
      {line && <Sentence word={item.word} text={line} />}
    </>
  );
}

function Recall({ drill, review }: { drill: Drill; review: boolean }) {
  return (
    <>
      <div className="word-origin">
        <Clock3 />
        {drill.retry ? 'Try again' : review ? 'Due for review' : 'Recall'}
      </div>
      <h2 className="focus-title">
        {drill.kind === 'context' ? 'Which word fits?' : 'Which word is it?'}
      </h2>
      <p className="focus-prompt">{drill.prompt}</p>
      {drill.hint && <p className="focus-clue">{drill.hint}</p>}
    </>
  );
}

const outcome: Record<Drill['kind'], string> = {
  meaning: 'You found the meaning.',
  word: 'You matched the definition.',
  context: 'You recalled the word.',
  typing: 'You recalled the word.',
  phrase: 'You chose the right phrase.',
  form: 'You chose the right form.',
  builder: 'You rebuilt the sentence.',
};

function milestone(previous: FocusProps['progress'], current: FocusProps['progress']) {
  return [
    current.level > previous.level && 'Level ' + current.level + ' unlocked!',
    previous.remaining > 0 && current.remaining === 0 && 'Daily goal reached',
    current.streak > previous.streak &&
      (current.streak === 1 ? 'Your streak has started' : current.streak + ' days in a row'),
  ]
    .filter(Boolean)
    .join(' · ');
}

function Feedback({
  item,
  drill,
  correct,
  later,
  achievement,
  children,
  typed,
}: {
  item: SavedWord;
  drill: Drill;
  correct: boolean;
  later: boolean;
  achievement: string;
  children: ReactNode;
  typed?: string;
}) {
  const line = drill.prompt.includes('_____')
    ? drill.prompt.replaceAll('_____', () => drill.answer)
    : drill.kind === 'builder'
      ? drill.answer
      : item.contextSentence || item.example;
  return (
    <div className="lesson-split">
      <div className="lesson-prompt">
        <div className="word-origin">
          <BookOpen /> {drill.retry ? 'Retry' : 'Word practice'}
        </div>
        <Headword item={item} />
        {line && <Sentence word={item.word} text={line} />}
      </div>
      <div className="focus-question">
        <div role="status" className={'focus-response' + (correct ? '' : ' missed')}>
          {correct ? <Check /> : <RotateCcw />}
          <div>
            <h3>
              {correct
                ? drill.retry
                  ? 'You got it on the retry.'
                  : later
                    ? 'You remembered it on another day.'
                    : outcome[drill.kind]
                : drill.retry
                  ? 'Keep practicing this one.'
                  : 'You’ll try this one again.'}
              {correct && <span>+{XP_PER_CORRECT} XP</span>}
            </h3>
            {typed && <SpellingFeedback typed={typed} expected={item.word} />}
            <p>{drill.tip ?? item.definition}</p>
            {achievement && <p className="focus-milestone">{achievement}</p>}
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

function nextLabel(drill: Drill) {
  if (drill.retry) return 'Try again';
  if (drill.kind === 'meaning') return 'Check the meaning';
  return drillSkill(drill.kind) === 'recall' ? 'Try from memory' : 'Use it in context';
}

function Exercise({
  item,
  drill,
  disabled,
  submit,
  edit,
  review,
}: {
  item: SavedWord;
  drill: Drill;
  disabled: boolean;
  review: boolean;
  edit: () => void;
  submit: (answer: string) => void;
}) {
  const [value, setValue] = useState('');
  const [picked, setPicked] = useState<number[]>([]);
  const building = drill.kind === 'builder';
  const recall = drillSkill(drill.kind) === 'recall';
  const meaning = drill.kind === 'meaning';
  const ready = building ? picked.length === drill.choices.length : !!value.trim();
  return (
    <form
      className="lesson-split"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) submit(building ? picked.map((i) => drill.choices[i]).join(' ') : value);
      }}
    >
      <div className="lesson-prompt">
        {meaning ? (
          <Reading item={item} edit={edit} />
        ) : recall ? (
          <Recall drill={drill} review={review} />
        ) : (
          <>
            <div className="word-origin">
              <BookOpen />
              {drill.retry
                ? 'Try again'
                : drill.source === 'reading'
                  ? 'Saved sentence'
                  : 'In context'}
            </div>
            {drill.kind === 'form' ? (
              <h2 className="focus-title">Which form fits?</h2>
            ) : (
              <Headword item={item} />
            )}
            {!building && <p className="focus-prompt">{drill.prompt}</p>}
          </>
        )}
      </div>
      <div className="focus-question">
        {recall ? (
          <label>
            Type the saved word
            <input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              disabled={disabled}
              placeholder="Your word or phrase"
              maxLength={200}
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
            />
          </label>
        ) : building ? (
          <>
            <h3>Rebuild the sentence</h3>
            <Builder
              tiles={drill.choices}
              picked={picked}
              setPicked={setPicked}
              disabled={disabled}
            />
          </>
        ) : (
          <>
            <h3>{meaning ? 'What does it mean?' : 'Complete the sentence'}</h3>
            <div className={meaning ? 'focus-options' : 'focus-options phrases'}>
              {drill.choices.map((choice, i) => (
                <button
                  key={choice}
                  type="button"
                  aria-keyshortcuts={String(i + 1)}
                  onClick={() => submit(choice)}
                  disabled={disabled}
                >
                  <kbd aria-hidden="true">{i + 1}</kbd>
                  {choice}
                  <ArrowRight />
                </button>
              ))}
            </div>
          </>
        )}
        <div className="focus-actions">
          {(recall || building) && (
            <button disabled={!ready || disabled} className="btn primary" type="submit">
              {building ? 'Check sentence' : 'Check word'} <ArrowRight />
            </button>
          )}
          <button type="button" className="link-btn" disabled={disabled} onClick={() => submit('')}>
            Show me the answer
          </button>
        </div>
      </div>
    </form>
  );
}

function Writing({
  item,
  answer,
  onFinish,
}: {
  item: SavedWord;
  answer?: string;
  onFinish: (line?: string) => void;
}) {
  const [text, setText] = useState('');
  const [compare, setCompare] = useState(false);
  const [error, setError] = useState('');
  const reference = item.contextSentence || item.example || answer;
  const field = useRef<HTMLTextAreaElement>(null);
  return (
    <div className="lesson-split">
      <div className="lesson-prompt">
        <div className="word-origin">
          <PencilLine />
          Your turn
        </div>
        <h2 className="focus-title">Make it yours.</h2>
        <Headword item={item} />
      </div>
      <div className="focus-question">
        {compare ? (
          <div className="sentence-check">
            <h3>You wrote</h3>
            <Sentence text={text} word={item.word} />
            <h3>{reference ? 'Compare with' : 'Check the meaning'}</h3>
            {reference ? <Sentence word={item.word} text={reference} /> : <p>{item.definition}</p>}
            <p>Does “{item.word}” have the meaning you intended?</p>
            <div className="focus-actions">
              <button className="btn primary" onClick={() => onFinish(text.trim())}>
                Yes, finish <Check />
              </button>
              <button className="link-btn" onClick={() => setCompare(false)}>
                Revise
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const problem = !buildContextCloze(item.word, text)
                ? 'Include “' + item.word + '” in your sentence.'
                : text.trim().split(/\s+/u).length <= item.word.trim().split(/\s+/u).length
                  ? 'Add a few words to finish your thought.'
                  : '';
              setError(problem);
              if (problem) {
                field.current?.focus();
                return;
              }
              setCompare(true);
            }}
          >
            <label>
              Write a sentence about your life using <b>{item.word}</b>.
              <textarea
                ref={field}
                spellCheck={false}
                rows={3}
                value={text}
                maxLength={500}
                required
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <div className="focus-actions">
              <button className="btn primary">
                Compare <ArrowRight />
              </button>
              <button type="button" className="link-btn" onClick={() => onFinish()}>
                Finish without writing
              </button>
            </div>
          </form>
        )}
        <p className="writing-privacy">
          Self-check only. Your draft isn’t graded or saved automatically.
        </p>
      </div>
    </div>
  );
}

type StudyProps = FocusProps & { word: SavedWord; skills: WordProgress };

type Stage = 'exercise' | 'write' | 'done' | { before: FocusProps['progress']; typed?: string };

function FocusRound({
  word,
  words,
  skills,
  busy,
  onPick,
  onAnswer,
  now,
  edit,
  addSentence,
  progress,
  focus,
}: StudyProps) {
  const [round, setRound] = useState(() => startWordPractice(word, words, skills, now));
  const [later] = useState(
    () => skills.readyForLater && drillSkill(round.questions[0].kind) === 'recall',
  );
  const [stage, setStage] = useState<Stage>('exercise');
  const [line, setLine] = useState<string>();
  const [error, setError] = useState('');
  const saving = useRef(false);
  const article = useRef<HTMLElement>(null);
  const { questions, session } = round;
  const index = session.attempts.length;
  const previous = questions[index - 1];
  const next = questions[index];
  const another =
    stage === 'done' && !focus ? focusWord(words, now, practiceKey(word.word)) : undefined;
  const advance = focus && (
    <button className="btn primary" onClick={() => focus.advance(session)}>
      {focus.last ? 'See recap' : 'Next word'} <ArrowRight />
    </button>
  );
  const reference = questions.find((q) => q.kind === 'phrase');
  const example = reference?.prompt.replaceAll('_____', () => reference.answer);
  const usage = stage === 'write' || (stage === 'exercise' && drillSkill(next.kind) === 'usage');
  const active =
    stage === 'exercise' ? (later && index === 0 ? 'later' : drillSkill(next.kind)) : undefined;
  const due = !!word.srs && word.srs.status !== 'new' && word.srs.dueAt <= now;
  const focused = !!focus;
  useLayoutEffect(() => {
    const el = article.current;
    if (!el || document.querySelector('dialog[open]')) return;
    if (!index && !focused) {
      // Scope number shortcuts to the exercise without preselecting an answer.
      if (document.activeElement === document.body) el.focus({ preventScroll: true });
      return;
    }
    const target = el.querySelector<HTMLElement>(
      'input,textarea,.focus-options button,.tile-bank button,.focus-actions .primary',
    );
    (target ?? el).focus({ preventScroll: true });
    if (index) el.scrollIntoView({ block: 'nearest' });
  }, [index, stage, focused]);

  const correctCount = session.attempts.filter((a) => a.correct).length;
  async function submit(value: string) {
    if (saving.current || busy || stage !== 'exercise') return;
    saving.current = true;
    setError('');
    try {
      const current = index ? round : { ...round, session: { ...session, startedAt: Date.now() } };
      const updated = await onAnswer(current, value, word);
      setRound(updated);
      setStage({
        before: progress,
        typed:
          !updated.session.attempts[index].correct && drillSkill(next.kind) === 'recall'
            ? value.trim()
            : undefined,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your answer.');
    } finally {
      saving.current = false;
    }
  }

  return (
    <section className={'word-focus' + (usage ? ' using-word' : '')} aria-label="Word practice">
      <article
        tabIndex={-1}
        ref={article}
        onKeyDown={(e) => {
          if (
            stage !== 'exercise' ||
            !next.choices.length ||
            next.kind === 'builder' ||
            busy ||
            e.altKey ||
            e.ctrlKey ||
            e.metaKey ||
            e.repeat ||
            e.nativeEvent.isComposing
          )
            return;
          const choice = next.choices[Number(e.key) - 1];
          if (choice) {
            e.preventDefault();
            void submit(choice);
          }
        }}
      >
        {stage === 'exercise' ? (
          <Exercise
            key={index}
            item={word}
            drill={next}
            submit={submit}
            edit={() => edit(word)}
            disabled={busy}
            review={due}
          />
        ) : typeof stage === 'object' ? (
          <Feedback
            item={word}
            drill={previous}
            correct={session.attempts[index - 1].correct}
            later={!!later && index === 1 && skills.later === 'first'}
            achievement={milestone(stage.before, progress)}
            typed={stage.typed}
          >
            <div className="focus-actions">
              {next ? (
                <button className="btn primary" onClick={() => setStage('exercise')}>
                  {nextLabel(next)} <ArrowRight />
                </button>
              ) : focus ? (
                <>
                  {advance}
                  <button className="link-btn" onClick={() => setStage('write')}>
                    Write your own <PencilLine />
                  </button>
                </>
              ) : (
                <>
                  <button className="btn primary" onClick={() => setStage('write')}>
                    Write your own <PencilLine />
                  </button>
                  <button className="link-btn" onClick={() => setStage('done')}>
                    Finish word
                  </button>
                </>
              )}
            </div>
          </Feedback>
        ) : stage === 'write' ? (
          <Writing
            item={word}
            answer={example}
            onFinish={(value) => {
              setLine(value);
              setStage('done');
            }}
          />
        ) : (
          <div className="lesson-split">
            <div className="lesson-prompt">
              <div className="word-origin">
                <Check />
                Practice complete
              </div>
              <Headword item={word} />
              <p className="focus-prompt">{word.definition}</p>
            </div>
            <div className="focus-question">
              {line && (
                <div className="sentence-check">
                  {(word.contextSentence || word.example) && (
                    <>
                      <h3>{word.contextSentence ? 'Saved sentence' : 'Example'}</h3>
                      <Sentence text={(word.contextSentence || word.example)!} word={word.word} />
                    </>
                  )}
                  <h3>You wrote · Self-checked</h3>
                  <Sentence text={line} word={word.word} />
                </div>
              )}
              {!word.contextSentence && (line || !word.example) && (
                <button
                  className="link-btn practice-sentence"
                  onClick={() => addSentence(word, line, focus ? session : undefined)}
                >
                  <PencilLine />
                  {line ? 'Practice my sentence' : 'Add a practice sentence'}
                </button>
              )}
              <p className="word-earned">
                <Check /> {correctCount} of {session.attempts.length} correct · +
                {correctCount * XP_PER_CORRECT} XP
              </p>
              {word.srs && (
                <div className="focus-schedule">
                  <p>
                    <Clock3 aria-hidden="true" />
                    {due ? (
                      'Ready for review'
                    ) : (
                      <>
                        Next review ·{' '}
                        <time dateTime={new Date(word.srs.dueAt).toISOString()}>
                          {new Date(word.srs.dueAt).toLocaleString(undefined, {
                            weekday: 'short',
                            month: 'short',
                            day: 'numeric',
                            hour: 'numeric',
                            minute: '2-digit',
                          })}
                        </time>
                      </>
                    )}
                  </p>
                  {!due && studyDay(word.srs.dueAt) !== studyDay(now) && (
                    <p>Try recalling it then without seeing the word first.</p>
                  )}
                </div>
              )}
              <div className="focus-actions">
                {advance}
                {another && (
                  <button className="btn primary" onClick={() => onPick(another)}>
                    Next word <ArrowRight />
                  </button>
                )}
                {!focus && (
                  <a href="#progress" className={another ? 'link-btn' : 'btn primary'}>
                    See progress <ArrowRight />
                  </a>
                )}
              </div>
            </div>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
      </article>
      <WordSteps current={active} skills={skills} />
    </section>
  );
}

function CaughtUp({ words, now, onPick, word }: FocusProps & { word: SavedWord }) {
  const today = studyDay(now);
  const recent = words
    .filter((item) => item.srs?.lastReviewedAt && studyDay(item.srs.lastReviewedAt) === today)
    .sort((a, b) => (b.srs?.lastReviewedAt ?? 0) - (a.srs?.lastReviewedAt ?? 0));
  const date = new Date(word.srs!.dueAt);
  return (
    <section className="caught-up" aria-label="Review schedule">
      <div>
        <div className="word-origin">
          <CircleCheck /> No reviews due
        </div>
        <h2>You’re caught up.</h2>
        <p>
          Next review{' '}
          <time dateTime={date.toISOString()}>
            {studyDay(date.getTime()) === today
              ? 'today'
              : date.toLocaleDateString(undefined, {
                  weekday: 'long',
                  month: 'short',
                  day: 'numeric',
                })}{' '}
            at {date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
          </time>{' '}
          · <strong>{word.word}</strong>
        </p>
        <div className="focus-actions">
          <a className="btn primary" href="#progress">
            See progress <ArrowRight />
          </a>
          <button className="link-btn" onClick={() => onPick(word)}>
            Practice early
          </button>
        </div>
      </div>
      {recent.length > 0 && (
        <div className="studied-today">
          <h3>
            Practiced today · {recent.length} {recent.length === 1 ? 'word' : 'words'}
          </h3>
          <div>
            {recent.slice(0, 6).map((item) => (
              <button key={item.word} onClick={() => onPick(item)} title="Practice this word">
                {item.word}
              </button>
            ))}
          </div>
          {recent.length > 6 && (
            <a className="link-btn" href="#wordbook">
              All words <ArrowRight />
            </a>
          )}
        </div>
      )}
    </section>
  );
}

export function TodayFocus(props: FocusProps) {
  const { word, activity, busy, startDaily } = props;
  if (!word)
    return (
      <section className="word-focus new-collection" aria-label="First word">
        <article>
          <div className="word-origin">
            <BookOpen /> Your first word
          </div>
          <Headword item={samples[0]} />
          <p className="starter-meaning">{samples[0].definition}</p>
          <Sentence word={samples[0].word} text={samples[0].example!} />
          <div className="focus-actions starter-actions">
            <button className="btn primary" disabled={busy} onClick={props.saveStarter}>
              Save and practice {samples[0].word} <ArrowRight />
            </button>
          </div>
          <div className="starter-help">
            <button
              className="link-btn"
              disabled={busy}
              onClick={startDaily}
              aria-description="Adds the five starter words to your wordbook."
            >
              <Play /> Start daily session
            </button>
            <span>with five starter words</span>
          </div>
        </article>
      </section>
    );

  const skills = activity.skills.get(practiceKey(word.word)) ?? {};
  return (
    <>
      {activity.error ? (
        <p role="alert">{activity.error}</p>
      ) : activity.sessions && props.caughtUp ? (
        <CaughtUp {...props} word={word} />
      ) : activity.sessions ? (
        <FocusRound {...props} word={word} skills={skills} />
      ) : (
        <p role="status">Opening practice history…</p>
      )}
    </>
  );
}
