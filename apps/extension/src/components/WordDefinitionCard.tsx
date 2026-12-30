import { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  ExternalLink,
  RefreshCw,
  Search,
  Volume2,
  X,
} from 'lucide-react';
import {
  formatEntryForCopy,
  getAudioUrl,
  getPhoneticText,
  isSafeHttpUrl,
} from '../services/wordService';
import type { ThemeTokens } from '../styles/theme';
import type {
  AccentPreference,
  DictionaryEntry,
  DictionaryResponse,
  DictionarySource,
  FontSizeOption,
  Meaning,
} from '../types/wordType';

const DEFAULT_MEANINGS_COUNT = 2;
const DEFAULT_DEFS_PER_MEANING = 2;
const DEFAULT_MAX_PILLS = 5;

function getFontScale(fontSize: FontSizeOption = 'md') {
  if (fontSize === 'sm') {
    return { title: 18, body: 12.5, example: 11.5, phonetic: 11.5, meta: 10.5 };
  }
  if (fontSize === 'lg') {
    return { title: 22, body: 14.5, example: 13.5, phonetic: 13, meta: 11.5 };
  }
  return { title: 20, body: 13.5, example: 12.5, phonetic: 12.5, meta: 11 };
}

function formatSourceLabel(source?: DictionarySource, explicit?: string): string | null {
  if (explicit) return explicit;
  if (!source || source === 'cache') return null;
  if (source === 'wiktionary') return 'Wiktionary';
  if (source === 'datamuse') return 'Datamuse';
  return 'Dictionary';
}

function aggregateTerms(meaning: Meaning, kind: 'synonyms' | 'antonyms', limit: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (list?: string[]) => {
    if (!list) return;
    for (const raw of list) {
      const term = raw.trim();
      if (!term) continue;
      const key = term.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(term);
      if (out.length >= limit) return;
    }
  };

  push(meaning[kind]);
  if (out.length < limit) {
    for (const def of meaning.definitions ?? []) {
      push(def[kind]);
      if (out.length >= limit) break;
    }
  }
  return out;
}

interface IconButtonProps {
  onClick: () => void;
  label: string;
  title?: string;
  disabled?: boolean;
  active?: boolean;
  activeBg?: string;
  activeColor?: string;
  tokens: ThemeTokens;
  children: ReactNode;
}

const ActionIconButton = ({
  onClick,
  label,
  title,
  disabled,
  active,
  activeBg,
  activeColor,
  tokens,
  children,
}: IconButtonProps) => {
  const [hover, setHover] = useState(false);

  const style: CSSProperties = {
    position: 'relative',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 30,
    height: 30,
    borderRadius: 8,
    border: 'none',
    padding: 0,
    cursor: disabled ? 'default' : 'pointer',
    background: active
      ? (activeBg ?? tokens.accentSoft)
      : hover && !disabled
        ? tokens.surfaceAlt
        : 'transparent',
    color: active
      ? (activeColor ?? tokens.accentText)
      : hover && !disabled
        ? tokens.text
        : tokens.textMuted,
    transition: 'background 0.14s ease, color 0.14s ease, transform 0.1s ease',
    flexShrink: 0,
    outlineOffset: 1,
  };

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={title ?? label}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={style}
    >
      {children}
    </button>
  );
};

const Skeleton = ({ tokens, compactMode }: { tokens: ThemeTokens; compactMode?: boolean }) => {
  const bar = (w: string, h: number, mb = 0): CSSProperties => ({
    width: w,
    height: h,
    borderRadius: 6,
    background: tokens.skeleton,
    marginBottom: mb,
    animation: 'gloss-pulse 1.4s ease-in-out infinite',
  });

  const padX = compactMode ? 12 : 16;

  return (
    <>
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          padding: `${compactMode ? 12 : 16}px ${padX}px ${compactMode ? 10 : 13}px ${padX}px`,
          borderBottom: `1px solid ${tokens.borderSubtle}`,
        }}
      >
        <div style={{ flex: 1 }}>
          <div style={bar('136px', 22, 8)} />
          <div style={bar('78px', 14)} />
        </div>
        <div style={bar('30px', 30)} />
      </div>
      <div style={{ padding: `${compactMode ? 10 : 14}px ${padX}px ${compactMode ? 12 : 16}px ${padX}px` }}>
        <div style={bar('58px', 18, 10)} />
        <div style={bar('100%', 13, 7)} />
        <div style={bar('88%', 13, 7)} />
        <div style={bar('64%', 13, 12)} />
        <div
          style={{
            borderLeft: `2.5px solid ${tokens.border}`,
            paddingLeft: 10,
          }}
        >
          <div style={bar('92%', 12, 5)} />
          <div style={bar('66%', 12)} />
        </div>
      </div>
    </>
  );
};

export interface WordDefinitionCardProps {
  tokens: ThemeTokens;
  isLoading?: boolean;
  wordData: DictionaryResponse | null;
  queriedWord?: string;
  errorMessage?: string | null;
  audioError?: string | null;
  isSaved?: boolean;
  canGoBack?: boolean;
  onGoBack?: () => void;
  onLookupWord?: (word: string) => void;
  onToggleSave?: (entry: DictionaryEntry) => void;
  onClose?: () => void;
  playAudio?: (url: string) => void;
  playingAudio?: boolean;
  maxBodyHeight?: number;
  // Extended optional props (backwards-compatible)
  preferredAccent?: AccentPreference;
  ttsFallback?: boolean;
  fontSize?: FontSizeOption;
  compactMode?: boolean;
  showSynonymsCount?: number;
  contextSentence?: string;
  sourceUrl?: string;
  onSpeakTts?: (word: string) => void;
  onBypassCache?: (word: string) => void;
  sourceLabel?: string;
  isCached?: boolean;
  suggestions?: string[];
  saveError?: string | null;
}

export const WordDefinitionCard = ({
  tokens,
  isLoading,
  wordData,
  queriedWord,
  errorMessage,
  audioError,
  isSaved,
  canGoBack,
  onGoBack,
  onLookupWord,
  onToggleSave,
  onClose,
  playAudio,
  playingAudio,
  maxBodyHeight,
  preferredAccent = 'any',
  ttsFallback = true,
  fontSize = 'md',
  compactMode = false,
  showSynonymsCount = DEFAULT_MAX_PILLS,
  contextSentence,
  sourceUrl: contextSourceUrl,
  onSpeakTts,
  onBypassCache,
  sourceLabel,
  isCached,
  suggestions,
  saveError,
}: WordDefinitionCardProps) => {
  const activeWordKey =
    Array.isArray(wordData) && wordData.length > 0
      ? wordData[0].word.toLowerCase()
      : (queriedWord ?? '').toLowerCase();

  const [expandedForKey, setExpandedForKey] = useState<string | null>(null);
  const [copiedWord, setCopiedWord] = useState<string | null>(null);
  const [inlineQueryState, setInlineQueryState] = useState<{ key: string; value: string }>({
    key: activeWordKey,
    value: '',
  });

  const expanded = expandedForKey === activeWordKey;
  const inlineQuery = inlineQueryState.key === activeWordKey ? inlineQueryState.value : '';
  const setInlineQuery = (value: string) => setInlineQueryState({ key: activeWordKey, value });
  const toggleExpanded = () =>
    setExpandedForKey((prev) => (prev === activeWordKey ? null : activeWordKey));

  const scale = getFontScale(fontSize);
  const padX = compactMode ? 12 : 16;
  const maxSynPills = Math.max(0, showSynonymsCount);
  const maxAntPills = Math.min(3, Math.max(0, showSynonymsCount));

  if (isLoading) {
    return <Skeleton tokens={tokens} compactMode={compactMode} />;
  }

  const headerStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: compactMode ? 6 : 10,
    padding: compactMode
      ? `11px ${padX}px 9px ${padX}px`
      : `15px ${padX}px 12px ${padX}px`,
    borderBottom: `1px solid ${tokens.borderSubtle}`,
  };

  const bodyStyle: CSSProperties = {
    padding: compactMode
      ? `10px ${padX}px 12px ${padX}px`
      : `13px ${padX}px 15px ${padX}px`,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    maxHeight: maxBodyHeight,
    boxSizing: 'border-box',
  };

  const externalLinkStyle: CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 5,
    padding: '5px 10px',
    borderRadius: 8,
    background: tokens.surfaceAlt,
    border: `1px solid ${tokens.border}`,
    color: tokens.textSecondary,
    fontSize: scale.meta + 1,
    fontWeight: 500,
    textDecoration: 'none',
  };

  const renderSuggestions = (list?: string[]) => {
    if (!list || list.length === 0 || !onLookupWord) return null;
    const unique = Array.from(new Set(list.map((s) => s.trim()).filter(Boolean))).slice(0, 6);
    if (unique.length === 0) return null;
    return (
      <div style={{ marginTop: 12 }}>
        <div
          style={{
            fontSize: 10.5,
            fontWeight: 700,
            letterSpacing: '0.05em',
            textTransform: 'uppercase',
            color: tokens.textSubtle,
            marginBottom: 6,
          }}
        >
          Did you mean
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {unique.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => onLookupWord(suggestion)}
              style={{
                border: `1px solid ${tokens.accentBorder}`,
                background: tokens.accentSoft,
                color: tokens.accentText,
                borderRadius: 9999,
                padding: '3px 10px',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              {suggestion}
            </button>
          ))}
        </div>
      </div>
    );
  };

  const renderFallbackLinks = (word: string) => {
    const clean = word.trim();
    if (!clean) return null;
    const encoded = encodeURIComponent(clean);
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
        <a
          href={`https://en.wiktionary.org/wiki/${encoded}`}
          target="_blank"
          rel="noopener noreferrer"
          style={externalLinkStyle}
        >
          <span>Wiktionary</span>
          <ExternalLink size={11} />
        </a>
        <a
          href={`https://www.google.com/search?q=define+${encoded}`}
          target="_blank"
          rel="noopener noreferrer"
          style={externalLinkStyle}
        >
          <span>Google</span>
          <ExternalLink size={11} />
        </a>
      </div>
    );
  };

  const renderInlineSearch = () => {
    if (!onLookupWord) return null;
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = inlineQuery.trim();
          if (trimmed) {
            onLookupWord(trimmed);
            setInlineQuery('');
          }
        }}
        className="gloss-focus-within"
        style={{
          marginTop: 12,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 9px',
          borderRadius: 10,
          border: `1px solid ${tokens.border}`,
          background: tokens.surfaceAlt,
        }}
      >
        <Search size={13} color={tokens.textMuted} style={{ flexShrink: 0 }} />
        <input
          type="text"
          value={inlineQuery}
          onChange={(e) => setInlineQuery(e.target.value)}
          placeholder="Try another word..."
          aria-label="Look up another word"
          style={{
            flex: 1,
            border: 'none',
            background: 'transparent',
            color: tokens.text,
            fontSize: 12.5,
            outline: 'none',
            fontFamily: 'inherit',
          }}
        />
      </form>
    );
  };

  // Error view
  if (errorMessage) {
    return (
      <>
        <div style={headerStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            {canGoBack && onGoBack && (
              <ActionIconButton onClick={onGoBack} label="Back" tokens={tokens}>
                <ArrowLeft size={15} />
              </ActionIconButton>
            )}
            <h2
              style={{
                margin: 0,
                fontSize: 17,
                fontWeight: 700,
                color: tokens.text,
                letterSpacing: '-0.02em',
              }}
            >
              Gloss
            </h2>
          </div>
          {onClose && (
            <ActionIconButton onClick={onClose} label="Close" title="Close (Esc)" tokens={tokens}>
              <X size={15} />
            </ActionIconButton>
          )}
        </div>
        <div style={bodyStyle}>
          <p style={{ margin: 0, fontSize: scale.body, lineHeight: 1.55, color: tokens.textSecondary }}>
            {errorMessage}
          </p>
          {renderSuggestions(suggestions)}
          {queriedWord && renderFallbackLinks(queriedWord)}
          {renderInlineSearch()}
        </div>
      </>
    );
  }

  if (!wordData) return null;

  // API 404 Not Found view
  if (!Array.isArray(wordData)) {
    const searchTarget = wordData.queriedWord || queriedWord || '';
    const notFoundSuggestions =
      suggestions && suggestions.length > 0 ? suggestions : wordData.suggestions;
    return (
      <>
        <div style={headerStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            {canGoBack && onGoBack && (
              <ActionIconButton onClick={onGoBack} label="Back" tokens={tokens}>
                <ArrowLeft size={15} />
              </ActionIconButton>
            )}
            <h2
              style={{
                margin: 0,
                fontSize: 17,
                fontWeight: 700,
                color: tokens.text,
                letterSpacing: '-0.02em',
              }}
            >
              {searchTarget ? `"${searchTarget}"` : wordData.title}
            </h2>
          </div>
          {onClose && (
            <ActionIconButton onClick={onClose} label="Close" title="Close (Esc)" tokens={tokens}>
              <X size={15} />
            </ActionIconButton>
          )}
        </div>
        <div style={bodyStyle}>
          <p style={{ margin: 0, fontSize: scale.body, lineHeight: 1.55, color: tokens.textSecondary }}>
            {wordData.message}
          </p>
          {renderSuggestions(notFoundSuggestions)}
          {renderFallbackLinks(searchTarget)}
          {renderInlineSearch()}
        </div>
      </>
    );
  }

  if (wordData.length === 0) return null;

  const entry = wordData[0];
  const phoneticText = getPhoneticText(entry, preferredAccent);
  const audioUrl = getAudioUrl(entry, preferredAccent);
  const hasRealAudio = Boolean(audioUrl && playAudio);
  const canUseTts = !hasRealAudio && Boolean(ttsFallback && onSpeakTts);
  const showSpeaker = hasRealAudio || canUseTts;

  const allMeanings = entry.meanings ?? [];
  const totalExtra =
    allMeanings.length > DEFAULT_MEANINGS_COUNT ||
    allMeanings.some((m) => (m.definitions?.length ?? 0) > DEFAULT_DEFS_PER_MEANING);
  const visibleMeanings = expanded ? allMeanings : allMeanings.slice(0, DEFAULT_MEANINGS_COUNT);

  const rawSourceUrl = contextSourceUrl || entry.sourceUrls?.[0];
  const safeSourceUrl = rawSourceUrl && isSafeHttpUrl(rawSourceUrl) ? rawSourceUrl : null;
  const resolvedSourceLabel = formatSourceLabel(entry.source, sourceLabel);
  const isCopied = copiedWord === entry.word;

  const handleCopy = () => {
    const text = formatEntryForCopy(entry);
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopiedWord(entry.word);
        setTimeout(() => setCopiedWord((prev) => (prev === entry.word ? null : prev)), 1500);
      })
      .catch(() => {});
  };

  const handleSpeak = () => {
    if (hasRealAudio && audioUrl && playAudio) {
      playAudio(audioUrl);
    } else if (canUseTts && onSpeakTts) {
      onSpeakTts(entry.word);
    }
  };

  return (
    <>
      <div style={headerStyle}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, minWidth: 0, flex: 1 }}>
          {canGoBack && onGoBack && (
            <div style={{ marginTop: 1 }}>
              <ActionIconButton onClick={onGoBack} label="Back to previous word" tokens={tokens}>
                <ArrowLeft size={15} />
              </ActionIconButton>
            </div>
          )}
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2
              style={{
                margin: 0,
                fontSize: scale.title,
                fontWeight: 700,
                letterSpacing: '-0.025em',
                color: tokens.text,
                lineHeight: 1.2,
                wordBreak: 'break-word',
              }}
            >
              {entry.word}
            </h2>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 6,
                marginTop: 4,
              }}
            >
              {phoneticText && (
                <span
                  style={{
                    fontSize: scale.phonetic,
                    fontWeight: 500,
                    color: tokens.accentText,
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, monospace',
                  }}
                >
                  {phoneticText}
                </span>
              )}
              {resolvedSourceLabel && (
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 600,
                    padding: '1px 6px',
                    borderRadius: 9999,
                    background: tokens.surfaceAlt,
                    border: `1px solid ${tokens.border}`,
                    color: tokens.textSubtle,
                    letterSpacing: '0.02em',
                  }}
                >
                  {resolvedSourceLabel}
                </span>
              )}
              {isCached && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                    fontSize: 10,
                    fontWeight: 600,
                    padding: '1px 6px',
                    borderRadius: 9999,
                    background: tokens.surfaceAlt,
                    border: `1px solid ${tokens.border}`,
                    color: tokens.textSubtle,
                  }}
                >
                  <Database size={9} />
                  <span>Cached</span>
                  {onBypassCache && (
                    <button
                      type="button"
                      onClick={() => onBypassCache(entry.word)}
                      title="Refresh definition from network"
                      aria-label="Refresh definition from network"
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: tokens.accentText,
                        padding: 0,
                        marginLeft: 1,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                      }}
                    >
                      <RefreshCw size={9} />
                    </button>
                  )}
                </span>
              )}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
          {showSpeaker && (
            <ActionIconButton
              onClick={handleSpeak}
              disabled={playingAudio}
              active={playingAudio}
              label={
                playingAudio
                  ? 'Playing pronunciation'
                  : canUseTts
                    ? 'Speak pronunciation (TTS)'
                    : 'Play pronunciation'
              }
              title={canUseTts ? 'Speak using browser voice (TTS)' : 'Play pronunciation'}
              tokens={tokens}
            >
              <Volume2
                size={15}
                style={
                  playingAudio ? { animation: 'gloss-pulse 0.8s ease-in-out infinite' } : undefined
                }
              />
              {canUseTts && (
                <span
                  style={{
                    position: 'absolute',
                    right: 1,
                    bottom: 1,
                    fontSize: 7,
                    fontWeight: 800,
                    lineHeight: 1,
                    padding: '1px 2px',
                    borderRadius: 3,
                    background: tokens.accentSoft,
                    color: tokens.accentText,
                    letterSpacing: '0.02em',
                  }}
                >
                  TTS
                </span>
              )}
            </ActionIconButton>
          )}

          {onToggleSave && (
            <ActionIconButton
              onClick={() => onToggleSave(entry)}
              active={isSaved}
              activeBg={tokens.bookmarkBg}
              activeColor={tokens.bookmarkActive}
              label={isSaved ? 'Remove from Wordbook' : 'Save to Wordbook'}
              tokens={tokens}
            >
              <Bookmark size={15} fill={isSaved ? 'currentColor' : 'none'} />
            </ActionIconButton>
          )}

          <ActionIconButton
            onClick={handleCopy}
            active={isCopied}
            activeBg={tokens.successBg}
            activeColor={tokens.success}
            label={isCopied ? 'Copied!' : 'Copy definition'}
            tokens={tokens}
          >
            {isCopied ? <Check size={15} /> : <Copy size={14} />}
          </ActionIconButton>

          {onClose && (
            <ActionIconButton onClick={onClose} label="Close" title="Close (Esc)" tokens={tokens}>
              <X size={15} />
            </ActionIconButton>
          )}
        </div>
      </div>

      <div style={bodyStyle}>
        {contextSentence && (
          <div
            style={{
              marginBottom: compactMode ? 9 : 12,
              padding: compactMode ? '6px 9px' : '8px 10px',
              borderRadius: 9,
              background: tokens.surfaceAlt,
              borderLeft: `2.5px solid ${tokens.accent}`,
              fontSize: scale.example,
              lineHeight: 1.45,
              color: tokens.textSecondary,
            }}
          >
            <div
              style={{
                fontSize: 9.5,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                color: tokens.textSubtle,
                marginBottom: 2,
              }}
            >
              Context
            </div>
            <span style={{ fontStyle: 'italic' }}>&ldquo;{contextSentence}&rdquo;</span>
          </div>
        )}

        {visibleMeanings.map((meaning, mIdx) => {
          const defs = expanded
            ? (meaning.definitions ?? []).slice(0, 4)
            : (meaning.definitions ?? []).slice(0, DEFAULT_DEFS_PER_MEANING);
          const synonyms =
            maxSynPills > 0 ? aggregateTerms(meaning, 'synonyms', maxSynPills) : [];
          const antonyms =
            maxAntPills > 0 ? aggregateTerms(meaning, 'antonyms', maxAntPills) : [];

          return (
            <div
              key={`${meaning.partOfSpeech}-${mIdx}`}
              style={
                mIdx > 0
                  ? {
                      marginTop: compactMode ? 9 : 12,
                      paddingTop: compactMode ? 9 : 12,
                      borderTop: `1px solid ${tokens.borderSubtle}`,
                    }
                  : undefined
              }
            >
              <span
                style={{
                  display: 'inline-block',
                  padding: '2px 8px',
                  borderRadius: 6,
                  background: tokens.accentSoft,
                  border: `1px solid ${tokens.accentBorder}`,
                  fontSize: 10,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  color: tokens.accentText,
                  marginBottom: compactMode ? 5 : 8,
                }}
              >
                {meaning.partOfSpeech}
              </span>

              <div style={{ display: 'flex', flexDirection: 'column', gap: compactMode ? 6 : 9 }}>
                {defs.map((def, dIdx) => (
                  <div key={`${mIdx}-${dIdx}`}>
                    <p
                      style={{
                        margin: 0,
                        fontSize: scale.body,
                        lineHeight: compactMode ? 1.45 : 1.55,
                        color: tokens.textSecondary,
                        display: 'flex',
                        gap: 7,
                      }}
                    >
                      {defs.length > 1 && (
                        <span
                          style={{
                            color: tokens.textSubtle,
                            fontSize: scale.meta + 1,
                            fontWeight: 600,
                            flexShrink: 0,
                            marginTop: 1,
                          }}
                        >
                          {dIdx + 1}.
                        </span>
                      )}
                      <span>{def.definition}</span>
                    </p>
                    {def.example && (
                      <blockquote
                        style={{
                          margin: `${compactMode ? 3 : 5}px 0 0 0`,
                          marginLeft: defs.length > 1 ? 16 : 0,
                          padding: '0 0 0 10px',
                          borderLeft: `2px solid ${tokens.accentBorder}`,
                          fontSize: scale.example,
                          lineHeight: 1.45,
                          color: tokens.textMuted,
                          fontStyle: 'italic',
                        }}
                      >
                        &ldquo;{def.example}&rdquo;
                      </blockquote>
                    )}
                  </div>
                ))}
              </div>

              {(synonyms.length > 0 || antonyms.length > 0) && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                    marginTop: compactMode ? 7 : 10,
                  }}
                >
                  {synonyms.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 5 }}>
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 700,
                          color: tokens.textSubtle,
                          textTransform: 'uppercase',
                          letterSpacing: '0.05em',
                          marginRight: 2,
                        }}
                      >
                        Syn
                      </span>
                      {synonyms.map((syn) =>
                        onLookupWord ? (
                          <button
                            key={syn}
                            type="button"
                            onClick={() => onLookupWord(syn)}
                            style={{
                              border: `1px solid ${tokens.border}`,
                              background: tokens.pillBg,
                              color: tokens.pillText,
                              borderRadius: 9999,
                              padding: '2px 8px',
                              fontSize: scale.meta + 0.5,
                              fontWeight: 500,
                              cursor: 'pointer',
                              fontFamily: 'inherit',
                            }}
                          >
                            {syn}
                          </button>
                        ) : (
                          <span
                            key={syn}
                            style={{
                              background: tokens.pillBg,
                              color: tokens.pillText,
                              borderRadius: 9999,
                              padding: '2px 8px',
                              fontSize: scale.meta + 0.5,
                              fontWeight: 500,
                            }}
                          >
                            {syn}
                          </span>
                        ),
                      )}
                    </div>
                  )}

                  {antonyms.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 5 }}>
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 700,
                          color: tokens.textSubtle,
                          textTransform: 'uppercase',
                          letterSpacing: '0.05em',
                          marginRight: 2,
                        }}
                      >
                        Ant
                      </span>
                      {antonyms.map((ant) =>
                        onLookupWord ? (
                          <button
                            key={ant}
                            type="button"
                            onClick={() => onLookupWord(ant)}
                            style={{
                              border: `1px solid ${tokens.dangerBorder}`,
                              background: tokens.dangerBg,
                              color: tokens.danger,
                              borderRadius: 9999,
                              padding: '2px 8px',
                              fontSize: scale.meta + 0.5,
                              fontWeight: 500,
                              cursor: 'pointer',
                              fontFamily: 'inherit',
                            }}
                          >
                            {ant}
                          </button>
                        ) : (
                          <span
                            key={ant}
                            style={{
                              background: tokens.dangerBg,
                              color: tokens.danger,
                              borderRadius: 9999,
                              padding: '2px 8px',
                              fontSize: scale.meta + 0.5,
                              fontWeight: 500,
                            }}
                          >
                            {ant}
                          </span>
                        ),
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {(audioError || saveError) && (
          <div
            role="alert"
            style={{
              marginTop: 10,
              padding: '7px 10px',
              borderRadius: 8,
              background: tokens.dangerBg,
              border: `1px solid ${tokens.dangerBorder}`,
              color: tokens.danger,
              fontSize: 12,
            }}
          >
            {saveError ?? audioError}
          </div>
        )}

        <div
          style={{
            marginTop: compactMode ? 9 : 12,
            paddingTop: compactMode ? 8 : 10,
            borderTop: `1px solid ${tokens.borderSubtle}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          {totalExtra ? (
            <button
              type="button"
              onClick={toggleExpanded}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                border: 'none',
                background: 'transparent',
                color: tokens.accentText,
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
                padding: 0,
                fontFamily: 'inherit',
              }}
            >
              {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              <span>{expanded ? 'Show less' : 'More definitions'}</span>
            </button>
          ) : (
            <span />
          )}

          {safeSourceUrl && (
            <a
              href={safeSourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 11.5,
                fontWeight: 500,
                color: tokens.textMuted,
                textDecoration: 'none',
              }}
            >
              <span>Source</span>
              <ExternalLink size={11} />
            </a>
          )}
        </div>
      </div>
    </>
  );
};
