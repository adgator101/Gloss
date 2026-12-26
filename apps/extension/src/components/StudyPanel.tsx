import { XP_PER_CORRECT } from '@gloss/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  GraduationCap,
  HelpCircle,
  Keyboard,
  Layers,
  RotateCcw,
  Sparkles,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  formatInterval,
  generateQuizQuestions,
  getDueWords,
  getWordSRS,
  reviewWordSRS,
} from '../services/srsService';
import type { ThemeTokens } from '../styles/theme';
import type { QuizQuestion, SRSRating, SavedWord, StudyMode } from '../types/wordType';

interface StudyPanelProps {
  tokens: ThemeTokens;
  savedWords: SavedWord[];
  ttsFallback: boolean;
  onRateWord: (word: string, rating: SRSRating) => Promise<void> | void;
  onPlayAudio?: (url: string) => void;
  onSpeakTts?: (word: string) => void;
  onOpenLookup: () => void;
}

const RATINGS: Array<{ key: SRSRating; shortcut: string; label: string }> = [
  { key: 'again', shortcut: '1', label: 'Again' },
  { key: 'hard', shortcut: '2', label: 'Hard' },
  { key: 'good', shortcut: '3', label: 'Good' },
  { key: 'easy', shortcut: '4', label: 'Easy' },
];

export const StudyPanel = ({
  tokens,
  savedWords,
  ttsFallback,
  onRateWord,
  onPlayAudio,
  onSpeakTts,
  onOpenLookup,
}: StudyPanelProps) => {
  const [mode, setMode] = useState<StudyMode>('flashcards');
  // Saving a review reorders storage. Track remaining words by name, not index.
  const [practiceDeck, setPracticeDeck] = useState<Set<string> | null>(null);

  // Flashcard state (keyed by word so switching cards resets cleanly without effects)
  const [flippedWordKey, setFlippedWordKey] = useState<string | null>(null);
  const [sessionReviewed, setSessionReviewed] = useState(0);
  const [isRating, setIsRating] = useState(false);
  const [rateErrorState, setRateErrorState] = useState<{ key: string; message: string } | null>(
    null,
  );

  // Quiz state
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestion[]>([]);
  const [quizIndex, setQuizIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [missedWords, setMissedWords] = useState<SavedWord[]>([]);
  const [quizCorrect, setQuizCorrect] = useState(0);
  const [quizDone, setQuizDone] = useState(false);
  const [quizError, setQuizError] = useState('');

  const activeWords = useMemo(() => savedWords.filter((w) => !w.deletedAt), [savedWords]);
  const dueWords = useMemo(() => getDueWords(activeWords), [activeWords]);
  const deck = practiceDeck ? activeWords.filter((word) => practiceDeck.has(word.word)) : dueWords;
  const currentCard = deck[0] ?? null;
  const currentCardKey = currentCard?.word.toLowerCase() ?? null;
  const isFlipped = currentCardKey !== null && flippedWordKey === currentCardKey;
  const rateError =
    currentCardKey !== null && rateErrorState?.key === currentCardKey
      ? rateErrorState.message
      : null;
  const effectiveSessionTotal = sessionReviewed + deck.length;

  const toggleFlip = useCallback(() => {
    if (!currentCardKey) return;
    setFlippedWordKey((prev) => (prev === currentCardKey ? null : currentCardKey));
  }, [currentCardKey]);

  const setFlippedTrue = useCallback(() => {
    if (!currentCardKey) return;
    setFlippedWordKey(currentCardKey);
  }, [currentCardKey]);

  const startQuiz = useCallback((sourceWords: SavedWord[]) => {
    const qs = generateQuizQuestions(sourceWords, Math.min(8, sourceWords.length));
    setQuizQuestions(qs);
    setQuizIndex(0);
    setSelectedOption(null);
    setMissedWords([]);
    setQuizCorrect(0);
    setQuizDone(false);
    setQuizError('');
  }, []);

  async function answerQuiz(question: QuizQuestion, option: string) {
    if (isRating || selectedOption !== null) return;
    setIsRating(true);
    setQuizError('');
    const correct = option === question.correctAnswer;
    try {
      await onRateWord(question.sourceWord.word, correct ? 'good' : 'again');
      setSelectedOption(option);
      if (correct) setQuizCorrect((count) => count + 1);
      else setMissedWords((words) => [...words, question.sourceWord]);
    } catch (error) {
      setQuizError(error instanceof Error ? error.message : 'Failed to save review.');
    } finally {
      setIsRating(false);
    }
  }

  const handleRate = useCallback(
    async (rating: SRSRating) => {
      if (!currentCard || !currentCardKey || isRating) return;
      setIsRating(true);
      setRateErrorState(null);
      try {
        await onRateWord(currentCard.word, rating);
        setSessionReviewed((prev) => prev + 1);
        setFlippedWordKey(null);
        setPracticeDeck((remaining) => {
          if (!remaining) return null;
          const next = new Set(remaining);
          next.delete(currentCard.word);
          return next;
        });
      } catch (err) {
        setRateErrorState({
          key: currentCardKey,
          message: err instanceof Error ? err.message : 'Failed to save review.',
        });
      } finally {
        setIsRating(false);
      }
    },
    [currentCard, currentCardKey, isRating, onRateWord],
  );

  // Keyboard shortcuts for flashcards: Space to flip, 1-4 to rate when flipped
  useEffect(() => {
    if (mode !== 'flashcards' || !currentCard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.repeat || target?.closest('input, textarea, select') || e.defaultPrevented) return;
      if (e.code === 'Space' && target?.closest('button')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        toggleFlip();
      } else if (isFlipped) {
        if (e.key === '1') void handleRate('again');
        else if (e.key === '2') void handleRate('hard');
        else if (e.key === '3') void handleRate('good');
        else if (e.key === '4') void handleRate('easy');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, currentCard, isFlipped, handleRate, toggleFlip]);

  const handleSpeakCard = (word: SavedWord) => {
    if (word.audioUrl && onPlayAudio) {
      onPlayAudio(word.audioUrl);
    } else if (ttsFallback && onSpeakTts) {
      onSpeakTts(word.word);
    }
  };

  if (activeWords.length === 0) {
    return (
      <div
        className="gloss-panel-enter"
        style={{
          borderRadius: 16,
          border: `1px dashed ${tokens.border}`,
          background: tokens.surface,
          padding: '32px 20px',
          textAlign: 'center',
        }}
      >
        <GraduationCap
          size={28}
          color={tokens.accentText}
          style={{ margin: '0 auto 10px auto', display: 'block' }}
        />
        <div style={{ fontSize: 14.5, fontWeight: 700, color: tokens.text }}>
          Ready to build your vocabulary
        </div>
        <p
          style={{
            margin: '6px auto 14px auto',
            fontSize: 12,
            color: tokens.textMuted,
            maxWidth: 260,
            lineHeight: 1.5,
          }}
        >
          Bookmark words as you read or watch videos. They&apos;ll appear here as smart flashcards
          and quizzes.
        </p>
        <button
          type="button"
          onClick={onOpenLookup}
          style={{
            border: 'none',
            borderRadius: 9,
            background: tokens.accent,
            color: '#ffffff',
            padding: '7px 14px',
            fontSize: 12.5,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Look up a word
        </button>
      </div>
    );
  }

  const ratingColor = (rating: SRSRating) => {
    switch (rating) {
      case 'again':
        return { bg: tokens.dangerBg, border: tokens.dangerBorder, text: tokens.danger };
      case 'hard':
        return { bg: tokens.warningBg, border: tokens.warningBorder, text: tokens.warning };
      case 'good':
        return { bg: tokens.successBg, border: tokens.successBorder, text: tokens.success };
      case 'easy':
        return { bg: tokens.infoBg, border: tokens.infoBorder, text: tokens.info };
    }
  };

  return (
    <div
      className="gloss-panel-enter"
      style={{ display: 'flex', flexDirection: 'column', gap: 11 }}
    >
      <div style={{ display: 'flex', gap: 8 }}>
        {(['daily', 'typing'] as const).map((practiceMode) => {
          const Icon = practiceMode === 'typing' ? Keyboard : GraduationCap;
          return (
            <button
              type="button"
              key={practiceMode}
              className="gloss-interactive"
              title="Open in Gloss Studio"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                padding: '8px 4px',
                flex: 1,
                color: tokens.accentText,
                background: tokens.accentSoft,
                borderRadius: 9,
                border: `1px solid ${tokens.accentBorder}`,
                fontSize: 12,
                fontWeight: 650,
                cursor: 'pointer',
              }}
              onClick={() =>
                void chrome.tabs.create({
                  url: chrome.runtime.getURL('studio/index.html#' + practiceMode),
                })
              }
            >
              <Icon size={14} />
              {practiceMode === 'daily' ? 'Daily session' : 'Typing recall'}
            </button>
          );
        })}
      </div>
      {/* Mode Toggle */}
      <div
        role="tablist"
        aria-label="Study mode"
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 4,
          padding: 3,
          borderRadius: 10,
          background: tokens.surfaceAlt,
          border: `1px solid ${tokens.borderSubtle}`,
        }}
      >
        {(
          [
            {
              id: 'flashcards',
              label: `Flashcards${dueWords.length ? ` (${dueWords.length})` : ''}`,
              icon: Layers,
            },
            { id: 'quiz', label: 'Quiz', icon: HelpCircle },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const active = mode === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              disabled={isRating}
              aria-selected={active}
              onClick={() => {
                setMode(id);
                if (
                  id === 'quiz' &&
                  quizQuestions.length === 0 &&
                  activeWords.length >= 2 &&
                  !quizDone
                ) {
                  startQuiz(activeWords);
                }
              }}
              className="gloss-interactive"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                padding: '6px 8px',
                borderRadius: 8,
                border: 'none',
                background: active ? tokens.surface : 'transparent',
                color: active ? tokens.text : tokens.textMuted,
                fontSize: 12,
                fontWeight: active ? 700 : 500,
                cursor: 'pointer',
                boxShadow: active ? tokens.elevationSm : 'none',
              }}
            >
              <Icon size={13} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* ─── FLASHCARDS MODE ─── */}
      {mode === 'flashcards' && (
        <>
          {!currentCard ? (
            <div
              style={{
                borderRadius: 16,
                border: `1px solid ${tokens.successBorder}`,
                background: tokens.surface,
                padding: '28px 18px',
                textAlign: 'center',
                boxShadow: tokens.elevationSm,
              }}
            >
              <Sparkles
                size={26}
                color={tokens.success}
                style={{ margin: '0 auto 10px auto', display: 'block' }}
              />
              <div style={{ fontSize: 15, fontWeight: 700, color: tokens.text }}>
                All caught up!
              </div>
              <p
                style={{
                  margin: '5px 0 14px 0',
                  fontSize: 12,
                  color: tokens.textMuted,
                  lineHeight: 1.5,
                }}
              >
                {sessionReviewed > 0
                  ? `You reviewed ${sessionReviewed} word${sessionReviewed === 1 ? '' : 's'} this session.`
                  : 'No words are due right now. Come back later or practice all saved words.'}
              </p>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => {
                    setPracticeDeck(new Set(activeWords.map((word) => word.word)));
                    setSessionReviewed(0);
                  }}
                  style={{
                    border: `1px solid ${tokens.border}`,
                    background: tokens.surfaceAlt,
                    color: tokens.textSecondary,
                    borderRadius: 9,
                    padding: '6px 12px',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Practice all ({activeWords.length})
                </button>
                {activeWords.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('quiz');
                      startQuiz(activeWords);
                    }}
                    style={{
                      border: 'none',
                      background: tokens.accent,
                      color: '#ffffff',
                      borderRadius: 9,
                      padding: '6px 12px',
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Take a quiz
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Progress */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 11,
                    color: tokens.textMuted,
                  }}
                >
                  <span>{practiceDeck ? 'Practice mode' : `${dueWords.length} due`}</span>
                  <span>
                    {sessionReviewed} reviewed
                    {effectiveSessionTotal > 0
                      ? ` · ${Math.min(100, Math.round((sessionReviewed / effectiveSessionTotal) * 100))}%`
                      : ''}
                  </span>
                </div>
                <div
                  style={{
                    height: 5,
                    borderRadius: 9999,
                    background: tokens.surfaceAlt,
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      height: '100%',
                      borderRadius: 9999,
                      background: tokens.accent,
                      width: `${Math.min(100, Math.round((sessionReviewed / Math.max(1, effectiveSessionTotal)) * 100))}%`,
                      transition: 'width 0.25s ease',
                    }}
                  />
                </div>
              </div>

              {/* Card */}
              <div
                role="button"
                tabIndex={0}
                aria-label={
                  isFlipped
                    ? 'Flashcard answer. Press Space to flip back'
                    : 'Flashcard word. Press Space to reveal definition'
                }
                onClick={toggleFlip}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    toggleFlip();
                  }
                }}
                style={{
                  minHeight: 196,
                  borderRadius: 16,
                  border: `1px solid ${isFlipped ? tokens.accentBorder : tokens.border}`,
                  background: tokens.surface,
                  boxShadow: tokens.elevationMd,
                  padding: '18px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  userSelect: 'none',
                  position: 'relative',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    top: 10,
                    right: 10,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  {((currentCard.audioUrl && onPlayAudio) || (ttsFallback && onSpeakTts)) && (
                    <button
                      type="button"
                      aria-label={`Pronounce ${currentCard.word}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSpeakCard(currentCard);
                      }}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 7,
                        border: `1px solid ${tokens.border}`,
                        background: tokens.surfaceAlt,
                        color: tokens.accentText,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                      }}
                    >
                      <Volume2 size={14} />
                    </button>
                  )}
                </div>

                {!isFlipped ? (
                  <div style={{ textAlign: 'center', padding: '14px 0' }}>
                    <div
                      style={{
                        fontSize: 24,
                        fontWeight: 800,
                        letterSpacing: '-0.03em',
                        color: tokens.text,
                        wordBreak: 'break-word',
                      }}
                    >
                      {currentCard.word}
                    </div>
                    {currentCard.phonetic && (
                      <div
                        style={{
                          marginTop: 6,
                          fontSize: 13,
                          color: tokens.accentText,
                          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, monospace',
                        }}
                      >
                        {currentCard.phonetic}
                      </div>
                    )}
                    <div
                      style={{
                        marginTop: 18,
                        fontSize: 11,
                        fontWeight: 600,
                        color: tokens.textSubtle,
                      }}
                    >
                      Click or press Space to reveal
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                    <div
                      style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}
                    >
                      <span style={{ fontSize: 16, fontWeight: 800, color: tokens.text }}>
                        {currentCard.word}
                      </span>
                      {currentCard.partOfSpeech && (
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 700,
                            textTransform: 'uppercase',
                            padding: '1px 6px',
                            borderRadius: 5,
                            background: tokens.accentSoft,
                            color: tokens.accentText,
                          }}
                        >
                          {currentCard.partOfSpeech}
                        </span>
                      )}
                    </div>

                    <p
                      style={{
                        margin: 0,
                        fontSize: 13.5,
                        lineHeight: 1.5,
                        color: tokens.textSecondary,
                      }}
                    >
                      {currentCard.definition || 'No definition saved.'}
                    </p>

                    {currentCard.example && (
                      <blockquote
                        style={{
                          margin: 0,
                          paddingLeft: 9,
                          borderLeft: `2px solid ${tokens.accentBorder}`,
                          fontSize: 12,
                          lineHeight: 1.45,
                          color: tokens.textMuted,
                          fontStyle: 'italic',
                        }}
                      >
                        &ldquo;{currentCard.example}&rdquo;
                      </blockquote>
                    )}

                    {currentCard.contextSentence && (
                      <div
                        style={{
                          padding: '6px 8px',
                          borderRadius: 7,
                          background: tokens.surfaceAlt,
                          fontSize: 11.5,
                          color: tokens.textMuted,
                          lineHeight: 1.4,
                        }}
                      >
                        <strong
                          style={{
                            color: tokens.textSubtle,
                            fontSize: 9.5,
                            textTransform: 'uppercase',
                          }}
                        >
                          Context:{' '}
                        </strong>
                        {currentCard.contextSentence}
                      </div>
                    )}

                    {currentCard.notes && (
                      <div
                        style={{
                          fontSize: 11.5,
                          color: tokens.textSecondary,
                          borderTop: `1px solid ${tokens.borderSubtle}`,
                          paddingTop: 6,
                        }}
                      >
                        <strong style={{ color: tokens.textSubtle, fontSize: 10 }}>Note: </strong>
                        {currentCard.notes}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {rateError && (
                <div
                  role="alert"
                  style={{
                    padding: '6px 9px',
                    borderRadius: 8,
                    background: tokens.dangerBg,
                    border: `1px solid ${tokens.dangerBorder}`,
                    color: tokens.danger,
                    fontSize: 11.5,
                  }}
                >
                  {rateError}
                </div>
              )}

              {/* Rating Buttons */}
              {isFlipped ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
                  {RATINGS.map(({ key, shortcut, label }) => {
                    const preview = reviewWordSRS(getWordSRS(currentCard), key);
                    const early = key !== 'again' && !dueWords.includes(currentCard);
                    const c = ratingColor(key);
                    return (
                      <button
                        key={key}
                        type="button"
                        disabled={isRating}
                        onClick={() => void handleRate(key)}
                        className="gloss-interactive"
                        style={{
                          border: `1px solid ${c.border}`,
                          background: c.bg,
                          color: c.text,
                          borderRadius: 10,
                          padding: '8px 4px',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 2,
                          cursor: isRating ? 'default' : 'pointer',
                        }}
                      >
                        <span style={{ fontSize: 12, fontWeight: 700 }}>{label}</span>
                        <span style={{ fontSize: 10, opacity: 0.88 }}>
                          {early ? 'On time' : formatInterval(preview.interval)} &middot; {shortcut}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={setFlippedTrue}
                  className="gloss-interactive"
                  style={{
                    width: '100%',
                    border: 'none',
                    borderRadius: 10,
                    background: tokens.accent,
                    color: '#ffffff',
                    padding: '9px 12px',
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: 'pointer',
                    boxShadow: tokens.elevationSm,
                  }}
                >
                  Show answer
                </button>
              )}
            </>
          )}
        </>
      )}

      {/* ─── QUIZ MODE ─── */}
      {mode === 'quiz' && (
        <>
          {activeWords.length < 2 ? (
            <div
              style={{
                borderRadius: 16,
                border: `1px dashed ${tokens.border}`,
                background: tokens.surface,
                padding: '26px 18px',
                textAlign: 'center',
              }}
            >
              <HelpCircle
                size={24}
                color={tokens.textSubtle}
                style={{ margin: '0 auto 8px auto', display: 'block' }}
              />
              <div style={{ fontSize: 13.5, fontWeight: 700, color: tokens.text }}>
                Save at least 2 words for a quiz
              </div>
              <p style={{ margin: '5px 0 0 0', fontSize: 12, color: tokens.textMuted }}>
                Multiple-choice questions compare meanings across your wordbook.
              </p>
            </div>
          ) : quizDone ? (
            <div
              style={{
                borderRadius: 16,
                border: `1px solid ${tokens.border}`,
                background: tokens.surface,
                padding: '24px 18px',
                textAlign: 'center',
                boxShadow: tokens.elevationSm,
              }}
            >
              <div style={{ fontSize: 28, fontWeight: 800, color: tokens.accentText }}>
                {quizCorrect}/{quizQuestions.length} · +{quizCorrect * XP_PER_CORRECT} XP
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, color: tokens.text, marginTop: 4 }}>
                {quizCorrect === quizQuestions.length ? 'Perfect score!' : 'Quiz complete'}
              </div>
              <p style={{ margin: '4px 0 14px 0', fontSize: 12, color: tokens.textMuted }}>
                {missedWords.length > 0
                  ? `${missedWords.length} word${missedWords.length === 1 ? '' : 's'} to reinforce.`
                  : 'You nailed every question in this round.'}
              </p>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 8 }}>
                {missedWords.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => startQuiz(missedWords)}
                    style={{
                      border: `1px solid ${tokens.warningBorder}`,
                      background: tokens.warningBg,
                      color: tokens.warning,
                      borderRadius: 9,
                      padding: '6px 12px',
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Retry missed
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => startQuiz(activeWords)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    border: 'none',
                    background: tokens.accent,
                    color: '#ffffff',
                    borderRadius: 9,
                    padding: '6px 12px',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <RotateCcw size={12} />
                  <span>New quiz</span>
                </button>
              </div>
            </div>
          ) : (
            (() => {
              const q = quizQuestions[quizIndex];
              if (!q) return null;
              const answered = selectedOption !== null;
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 11,
                      color: tokens.textMuted,
                    }}
                  >
                    <span>
                      Question {quizIndex + 1} of {quizQuestions.length}
                    </span>
                    <span>Score: {quizCorrect}</span>
                  </div>

                  <div
                    style={{
                      borderRadius: 14,
                      border: `1px solid ${tokens.border}`,
                      background: tokens.surface,
                      padding: '14px 14px',
                      boxShadow: tokens.elevationSm,
                    }}
                  >
                    <div
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.06em',
                        color: tokens.accentText,
                        marginBottom: 5,
                      }}
                    >
                      {q.type === 'context'
                        ? 'Fill in the blank'
                        : q.type === 'meaning'
                          ? 'Choose the meaning'
                          : 'Choose the word'}
                    </div>
                    <div
                      style={{
                        fontSize: q.type === 'meaning' ? 18 : 13.5,
                        fontWeight: q.type === 'meaning' ? 800 : 600,
                        color: tokens.text,
                        lineHeight: 1.45,
                      }}
                    >
                      {q.prompt}
                    </div>
                    {q.partOfSpeech && (
                      <span
                        style={{
                          display: 'inline-block',
                          marginTop: 6,
                          fontSize: 10,
                          fontWeight: 600,
                          padding: '1px 6px',
                          borderRadius: 5,
                          background: tokens.surfaceAlt,
                          color: tokens.textMuted,
                        }}
                      >
                        {q.partOfSpeech}
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {q.options.map((opt) => {
                      const isCorrectOpt = opt === q.correctAnswer;
                      const isPicked = opt === selectedOption;
                      let bg = tokens.surface;
                      let border = tokens.border;
                      let color = tokens.textSecondary;

                      if (answered) {
                        if (isCorrectOpt) {
                          bg = tokens.successBg;
                          border = tokens.successBorder;
                          color = tokens.success;
                        } else if (isPicked) {
                          bg = tokens.dangerBg;
                          border = tokens.dangerBorder;
                          color = tokens.danger;
                        }
                      }

                      return (
                        <button
                          key={opt}
                          type="button"
                          disabled={answered || isRating}
                          onClick={() => void answerQuiz(q, opt)}
                          className="gloss-interactive"
                          style={{
                            width: '100%',
                            textAlign: 'left',
                            padding: '9px 11px',
                            borderRadius: 10,
                            border: `1px solid ${border}`,
                            background: bg,
                            color,
                            fontSize: 12.5,
                            fontWeight: answered && isCorrectOpt ? 700 : 500,
                            lineHeight: 1.4,
                            cursor: answered ? 'default' : 'pointer',
                            display: 'flex',
                            alignItems: 'flex-start',
                            justifyContent: 'space-between',
                            gap: 8,
                          }}
                        >
                          <span>{opt}</span>
                          {answered && isCorrectOpt && (
                            <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                          )}
                          {answered && isPicked && !isCorrectOpt && (
                            <XCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {quizError && (
                    <p role="alert" style={{ color: tokens.danger }}>
                      {quizError}
                    </p>
                  )}
                  {answered && (
                    <p
                      role="status"
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        color:
                          selectedOption === q.correctAnswer
                            ? tokens.success
                            : tokens.textSecondary,
                      }}
                    >
                      {selectedOption === q.correctAnswer
                        ? `Correct! +${XP_PER_CORRECT} XP`
                        : `Answer · ${q.correctAnswer}`}
                    </p>
                  )}
                  {answered && (
                    <button
                      type="button"
                      onClick={() => {
                        if (quizIndex + 1 >= quizQuestions.length) {
                          setQuizDone(true);
                        } else {
                          setQuizIndex((i) => i + 1);
                          setSelectedOption(null);
                        }
                      }}
                      style={{
                        width: '100%',
                        border: 'none',
                        borderRadius: 10,
                        background: tokens.accent,
                        color: '#ffffff',
                        padding: '8px 12px',
                        fontSize: 12.5,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {quizIndex + 1 >= quizQuestions.length ? 'See results' : 'Next question'}
                    </button>
                  )}
                </div>
              );
            })()
          )}
        </>
      )}
    </div>
  );
};
