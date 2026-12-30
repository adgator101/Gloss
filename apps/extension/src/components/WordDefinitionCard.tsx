import { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ArrowLeft, Bookmark, Check, Search, Volume2 } from 'lucide-react';
import { withMeaning } from '@gloss/core';
import { matchingContext } from '../services/selectionContext';
import { getAudioUrl, getPhoneticText } from '../services/wordService';
import type { ThemeTokens } from '../styles/theme';
import type {
  AccentPreference,
  DictionaryEntry,
  DictionaryResponse,
  FontSizeOption,
  Meaning,
} from '../types/wordType';

const FIRST_MEANINGS = 3;
const sizes = {
  sm: { title: 22, body: 14, small: 13 },
  md: { title: 25, body: 15.5, small: 14 },
  lg: { title: 29, body: 17.5, small: 16 },
};

function related(meanings: Meaning[], kind: 'synonyms' | 'antonyms', limit: number) {
  const terms = meanings.flatMap((m) => [
    ...(m[kind] ?? []),
    ...m.definitions.flatMap((d) => d[kind] ?? []),
  ]);
  return [...new Set(terms.map((term) => term.trim()).filter(Boolean))].slice(0, limit);
}

export interface WordDefinitionCardProps {
  tokens: ThemeTokens;
  isLoading?: boolean;
  wordData: DictionaryResponse | null;
  queriedWord?: string;
  errorMessage?: string | null;
  audioError?: string | null;
  lookupUnconfirmed?: boolean;
  saveError?: string | null;
  // Link or unlock directly from the definition when the account needs it.
  saveLabel?: string;
  saving?: boolean;
  isSaved?: boolean;
  // What the review made a moment ago earned.
  reviewed?: string;
  canGoBack?: boolean;
  onGoBack?: () => void;
  onLookupWord?: (word: string) => void;
  onToggleSave?: (entry: DictionaryEntry, remove?: boolean) => void;
  // Keeps the save shortcut on the same meaning as the button.
  onChoose?: (entry: DictionaryEntry) => void;
  playAudio?: (url: string) => void;
  playingAudio?: boolean;
  onSpeakTts?: (word: string) => void;
  maxBodyHeight?: number;
  preferredAccent?: AccentPreference;
  fontSize?: FontSizeOption;
  synonyms?: number;
  contextSentence?: string;
  suggestions?: string[];
}

// The page around the tooltip has no Gloss stylesheet, so styles stay inline.
export const WordDefinitionCard = ({
  tokens,
  isLoading,
  wordData,
  queriedWord,
  errorMessage,
  audioError,
  lookupUnconfirmed,
  saveError,
  saveLabel,
  saving,
  isSaved,
  reviewed,
  canGoBack,
  onGoBack,
  onLookupWord,
  onToggleSave,
  onChoose,
  playAudio,
  playingAudio,
  onSpeakTts,
  maxBodyHeight,
  preferredAccent = 'any',
  fontSize = 'md',
  synonyms: limit = 5,
  contextSentence: excerpt,
  suggestions,
}: WordDefinitionCardProps) => {
  const entry = Array.isArray(wordData) ? wordData[0] : undefined;
  const key = (entry?.word ?? queriedWord ?? '').toLowerCase();
  const contextSentence = matchingContext(key, excerpt);
  const [expandedFor, setExpandedFor] = useState<string>();
  const [chosen, setChosen] = useState<{ key: string; meaning: number; definition: number }>();
  const [query, setQuery] = useState('');
  const size = sizes[fontSize];
  const expanded = expandedFor === key;

  const quiet: CSSProperties = {
    border: 'none',
    background: 'transparent',
    padding: 0,
    color: tokens.accentText,
    font: 'inherit',
    fontSize: size.small,
    fontWeight: 650,
    cursor: 'pointer',
  };
  const round: CSSProperties = {
    display: 'inline-grid',
    placeItems: 'center',
    flexShrink: 0,
    width: 36,
    height: 36,
    padding: 0,
    border: 'none',
    borderRadius: 18,
    background: tokens.surfaceAlt,
    color: tokens.text,
    cursor: 'pointer',
  };
  const back = canGoBack && onGoBack && (
    <button type="button" aria-label="Back" title="Back" onClick={onGoBack} style={round}>
      <ArrowLeft size={18} />
    </button>
  );
  const frame = (title: ReactNode, body: ReactNode, footer?: ReactNode) => (
    <>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          maxHeight: maxBodyHeight,
          overflowY: 'auto',
          overscrollBehavior: 'contain',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '10px 16px 8px',
            flexShrink: 0,
          }}
        >
          {back}
          {title}
        </div>
        <div
          style={{
            padding: '0 16px 12px',
            overflowY: 'auto',
            overscrollBehavior: 'contain',
            minHeight: maxBodyHeight ? Math.min(88, maxBodyHeight / 2) : undefined,
          }}
        >
          {body}
        </div>
      </div>
      {footer}
    </>
  );

  if (isLoading)
    return (
      <div style={{ padding: '16px 16px 20px' }}>
        {['46%', '92%', '70%'].map((width, i) => (
          <div
            key={width}
            style={{
              width,
              height: i ? 13 : 24,
              marginTop: i ? 12 : 0,
              borderRadius: 6,
              background: tokens.skeleton,
              animation: 'gloss-pulse 1.4s ease-in-out infinite',
            }}
          />
        ))}
      </div>
    );

  if (!entry) {
    const miss = wordData && !Array.isArray(wordData) ? wordData : undefined;
    if (!miss && !errorMessage) return null;
    const word = miss?.queriedWord || queriedWord;
    const close = [...new Set(suggestions?.length ? suggestions : (miss?.suggestions ?? []))];
    return frame(
      <h2 style={{ margin: 0, fontSize: 19, fontWeight: 700, color: tokens.text }}>
        {word ? `“${word}”` : 'Pick a word'}
      </h2>,
      <>
        <p style={{ margin: 0, fontSize: size.body, lineHeight: 1.5, color: tokens.textSecondary }}>
          {errorMessage ?? miss?.message}
        </p>
        {onLookupWord && close.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', marginTop: 10 }}>
            <span style={{ fontSize: size.small, color: tokens.textMuted }}>Did you mean</span>
            {close.slice(0, 5).map((term) => (
              <button key={term} type="button" onClick={() => onLookupWord(term)} style={quiet}>
                {term}
              </button>
            ))}
          </div>
        )}
        {onLookupWord && (
          <form
            className="gloss-focus-within"
            onSubmit={(e) => {
              e.preventDefault();
              if (query.trim()) onLookupWord(query.trim());
              setQuery('');
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              marginTop: 14,
              padding: '9px 12px',
              borderRadius: 10,
              border: `1px solid ${tokens.border}`,
            }}
          >
            <Search size={16} color={tokens.textMuted} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Try another word"
              aria-label="Look up another word"
              style={{
                flex: 1,
                minWidth: 0,
                border: 'none',
                outline: 'none',
                background: 'transparent',
                color: tokens.text,
                font: 'inherit',
                fontSize: 15,
              }}
            />
          </form>
        )}
      </>,
    );
  }

  const phonetic = getPhoneticText(entry, preferredAccent);
  const audio = getAudioUrl(entry, preferredAccent);
  const speak =
    audio && playAudio
      ? () => playAudio(audio)
      : onSpeakTts
        ? () => onSpeakTts(entry.word)
        : undefined;
  const all = entry.meanings.flatMap((meaning, m) =>
    meaning.definitions.map((definition, d) => ({ meaning, definition, m, d })),
  );
  const shown = expanded ? all.slice(0, 12) : all.slice(0, FIRST_MEANINGS);
  const picked = chosen?.key === key ? chosen : { meaning: 0, definition: 0 };
  const choosing = Boolean(onToggleSave) && !isSaved && shown.length > 1;
  const terms = [
    ['Similar', related(entry.meanings, 'synonyms', limit)],
    ['Opposite', related(entry.meanings, 'antonyms', Math.min(3, limit))],
  ] as const;

  return frame(
    <>
      <div style={{ flex: 1, minWidth: 0 }}>
        <h2
          style={{
            margin: 0,
            fontSize: size.title,
            fontWeight: 750,
            lineHeight: 1.15,
            letterSpacing: '-0.02em',
            color: tokens.text,
            overflowWrap: 'anywhere',
          }}
        >
          {entry.word}
        </h2>
        {phonetic && (
          <span style={{ fontSize: size.small, color: tokens.textMuted }}>{phonetic}</span>
        )}
      </div>
      {speak && (
        <button
          type="button"
          aria-label="Play pronunciation"
          title="Listen"
          disabled={playingAudio}
          onClick={speak}
          style={round}
        >
          <Volume2 size={18} />
        </button>
      )}
    </>,
    <>
      {contextSentence && (
        <p
          style={{
            margin: '0 0 12px',
            padding: '9px 12px',
            borderRadius: 8,
            background: tokens.bookmarkBg,
            color: tokens.text,
            fontSize: size.small,
            lineHeight: 1.45,
          }}
        >
          “{contextSentence}”
        </p>
      )}
      <div
        role={choosing ? 'radiogroup' : undefined}
        aria-label={choosing ? 'Which meaning fits?' : undefined}
        style={{ display: 'grid', gap: 4 }}
      >
        {shown.map(({ meaning, definition, m, d }, i) => {
          const on = choosing && picked.meaning === m && picked.definition === d;
          const text = (
            <span style={{ minWidth: 0 }}>
              {(i === 0 || shown[i - 1].m !== m) && (
                <span style={{ display: 'block', fontSize: size.small, color: tokens.textMuted }}>
                  {meaning.partOfSpeech}
                </span>
              )}
              <span>{definition.definition}</span>
              {definition.example && (on || !choosing) && (
                <span style={{ display: 'block', marginTop: 3, color: tokens.textMuted }}>
                  “{definition.example}”
                </span>
              )}
            </span>
          );
          const row: CSSProperties = {
            display: 'flex',
            gap: 10,
            width: '100%',
            padding: choosing ? '7px 9px' : '4px 0',
            border: 'none',
            borderRadius: 9,
            background: on ? tokens.accentSoft : 'transparent',
            color: tokens.text,
            font: 'inherit',
            fontSize: size.body,
            lineHeight: 1.42,
            textAlign: 'left',
          };
          return choosing ? (
            <button
              key={m + '-' + d}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => {
                setChosen({ key, meaning: m, definition: d });
                onChoose?.(withMeaning(entry, m, d));
              }}
              style={{ ...row, cursor: 'pointer' }}
            >
              <span
                aria-hidden="true"
                style={{
                  flexShrink: 0,
                  width: 16,
                  height: 16,
                  marginTop: i === 0 || shown[i - 1].m !== m ? 23 : 3,
                  borderRadius: 8,
                  border: `2px solid ${on ? tokens.accent : tokens.textSubtle}`,
                  boxShadow: on ? `inset 0 0 0 3px ${tokens.surface}` : undefined,
                  background: on ? tokens.accent : 'transparent',
                }}
              />
              {text}
            </button>
          ) : (
            <div key={m + '-' + d} style={row}>
              {text}
            </div>
          );
        })}
      </div>
      {expanded &&
        onLookupWord &&
        terms.map(
          ([label, list]) =>
            list.length > 0 && (
              <div
                key={label}
                style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 12px', marginTop: 10 }}
              >
                <span style={{ fontSize: size.small, color: tokens.textMuted }}>{label}</span>
                {list.map((term) => (
                  <button key={term} type="button" onClick={() => onLookupWord(term)} style={quiet}>
                    {term}
                  </button>
                ))}
              </div>
            ),
        )}
      {(all.length > FIRST_MEANINGS || terms.some(([, list]) => list.length > 0)) && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpandedFor(expanded ? undefined : key)}
          style={{ ...quiet, marginTop: 10 }}
        >
          {expanded ? 'Show less' : 'Show more'}
        </button>
      )}
    </>,
    onToggleSave && (
      <div style={{ padding: '10px 16px 14px', borderTop: `1px solid ${tokens.borderSubtle}` }}>
        {lookupUnconfirmed && (
          <p role="status" style={{ margin: '0 0 9px', fontSize: size.small }}>
            Gloss couldn’t confirm this lookup in your progress.
          </p>
        )}
        {(saveError || audioError) && (
          <p role="alert" style={{ margin: '0 0 9px', fontSize: size.small, color: tokens.danger }}>
            {saveError ?? audioError}
          </p>
        )}
        {saving ? (
          <button type="button" disabled style={primary(tokens)}>
            {isSaved ? 'Removing…' : 'Saving…'}
          </button>
        ) : isSaved && !saveLabel ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44 }}>
            <Check size={20} color={tokens.success} />
            <span style={{ flex: 1, fontWeight: 650, color: tokens.success }}>
              {reviewed ?? 'In your wordbook'}
            </span>
            <button type="button" onClick={() => onToggleSave(entry, true)} style={quiet}>
              Remove
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() =>
              onToggleSave(withMeaning(entry, picked.meaning, picked.definition), !!isSaved)
            }
            style={primary(tokens)}
          >
            <Bookmark size={18} />
            {saveLabel ?? (saveError ? 'Try saving again' : 'Save word')}
          </button>
        )}
      </div>
    ),
  );
};

const primary = (tokens: ThemeTokens): CSSProperties => ({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 8,
  width: '100%',
  minHeight: 44,
  border: 'none',
  borderRadius: 10,
  background: tokens.mode === 'dark' ? '#ffc233' : '#1b1d3f',
  color: tokens.mode === 'dark' ? '#1b1d3f' : '#ffffff',
  font: 'inherit',
  fontSize: 16,
  fontWeight: 700,
  cursor: 'pointer',
});
