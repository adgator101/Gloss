import { useState } from 'react';
import type { CSSProperties } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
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
import type { DictionaryEntry, DictionaryResponse } from '../types/wordType';

const DEFAULT_MEANINGS_COUNT = 2;
const DEFAULT_DEFS_PER_MEANING = 2;
const MAX_PILLS = 5;

interface IconButtonProps {
  onClick: () => void;
  label: string;
  title?: string;
  disabled?: boolean;
  active?: boolean;
  activeBg?: string;
  activeColor?: string;
  tokens: ThemeTokens;
  children: React.ReactNode;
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
    outline: 'none',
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

const Skeleton = ({ tokens }: { tokens: ThemeTokens }) => {
  const bar = (w: string, h: number, mb = 0): CSSProperties => ({
    width: w,
    height: h,
    borderRadius: 6,
    background: tokens.skeleton,
    marginBottom: mb,
    animation: 'gloss-pulse 1.4s ease-in-out infinite',
  });

  return (
    <>
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          padding: '16px 16px 13px 16px',
          borderBottom: `1px solid ${tokens.borderSubtle}`,
        }}
      >
        <div style={{ flex: 1 }}>
          <div style={bar('136px', 22, 8)} />
          <div style={bar('78px', 14)} />
        </div>
        <div style={bar('30px', 30)} />
      </div>
      <div style={{ padding: '14px 16px 16px 16px' }}>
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

interface WordDefinitionCardProps {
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
}: WordDefinitionCardProps) => {
  const [expanded, setExpanded] = useState(false);
  const [copiedWord, setCopiedWord] = useState<string | null>(null);
  const [inlineQuery, setInlineQuery] = useState('');

  if (isLoading) {
    return <Skeleton tokens={tokens} />;
  }

  const headerStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
    padding: '15px 16px 12px 16px',
    borderBottom: `1px solid ${tokens.borderSubtle}`,
  };

  const bodyStyle: CSSProperties = {
    padding: '13px 16px 15px 16px',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    maxHeight: maxBodyHeight,
    boxSizing: 'border-box',
  };

  const externalLinkStyle: CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 5,
    padding: '6px 10px',
    borderRadius: 8,
    background: tokens.surfaceAlt,
    border: `1px solid ${tokens.border}`,
    color: tokens.textSecondary,
    fontSize: 12,
    fontWeight: 500,
    textDecoration: 'none',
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
        style={{
          marginTop: 12,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 8px',
          borderRadius: 10,
          border: `1px solid ${tokens.border}`,
          background: tokens.surfaceAlt,
        }}
      >
        <Search size={13} color={tokens.textMuted} />
        <input
          type="text"
          value={inlineQuery}
          onChange={(e) => setInlineQuery(e.target.value)}
          placeholder="Try another word..."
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
          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: tokens.textSecondary }}>
            {errorMessage}
          </p>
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
          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: tokens.textSecondary }}>
            {wordData.message}
          </p>
          {renderFallbackLinks(searchTarget)}
          {renderInlineSearch()}
        </div>
      </>
    );
  }

  if (wordData.length === 0) return null;

  const entry = wordData[0];
  const phoneticText = getPhoneticText(entry);
  const audioUrl = getAudioUrl(entry);
  const allMeanings = entry.meanings ?? [];
  const totalExtra =
    allMeanings.length > DEFAULT_MEANINGS_COUNT ||
    allMeanings.some((m) => (m.definitions?.length ?? 0) > DEFAULT_DEFS_PER_MEANING);
  const visibleMeanings = expanded ? allMeanings : allMeanings.slice(0, DEFAULT_MEANINGS_COUNT);
  const rawSourceUrl = entry.sourceUrls?.[0];
  const sourceUrl = rawSourceUrl && isSafeHttpUrl(rawSourceUrl) ? rawSourceUrl : null;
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
                fontSize: 20,
                fontWeight: 700,
                letterSpacing: '-0.025em',
                color: tokens.text,
                lineHeight: 1.2,
                wordBreak: 'break-word',
              }}
            >
              {entry.word}
            </h2>
            {phoneticText && (
              <span
                style={{
                  display: 'inline-block',
                  marginTop: 4,
                  fontSize: 12.5,
                  fontWeight: 500,
                  color: tokens.accentText,
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, monospace',
                }}
              >
                {phoneticText}
              </span>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
          {audioUrl && playAudio && (
            <ActionIconButton
              onClick={() => playAudio(audioUrl)}
              disabled={playingAudio}
              active={playingAudio}
              label={playingAudio ? 'Playing pronunciation' : 'Play pronunciation'}
              tokens={tokens}
            >
              <Volume2
                size={15}
                style={playingAudio ? { animation: 'gloss-pulse 0.8s ease-in-out infinite' } : undefined}
              />
            </ActionIconButton>
          )}

          {onToggleSave && (
            <ActionIconButton
              onClick={() => onToggleSave(entry)}
              active={isSaved}
              activeBg={tokens.bookmarkBg}
              activeColor={tokens.bookmarkActive}
              label={isSaved ? 'Remove from Saved' : 'Save word'}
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
        {visibleMeanings.map((meaning, mIdx) => {
          const defs = expanded
            ? (meaning.definitions ?? []).slice(0, 4)
            : (meaning.definitions ?? []).slice(0, DEFAULT_DEFS_PER_MEANING);
          const synonyms = (
            meaning.synonyms?.length ? meaning.synonyms : meaning.definitions?.[0]?.synonyms ?? []
          ).slice(0, MAX_PILLS);
          const antonyms = (
            meaning.antonyms?.length ? meaning.antonyms : meaning.definitions?.[0]?.antonyms ?? []
          ).slice(0, 3);

          return (
            <div
              key={`${meaning.partOfSpeech}-${mIdx}`}
              style={
                mIdx > 0
                  ? {
                      marginTop: 12,
                      paddingTop: 12,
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
                  fontSize: 10.5,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  color: tokens.accentText,
                  marginBottom: 8,
                }}
              >
                {meaning.partOfSpeech}
              </span>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                {defs.map((def, dIdx) => (
                  <div key={`${mIdx}-${dIdx}`}>
                    <p
                      style={{
                        margin: 0,
                        fontSize: 13.5,
                        lineHeight: 1.55,
                        color: tokens.textSecondary,
                        display: 'flex',
                        gap: 7,
                      }}
                    >
                      {defs.length > 1 && (
                        <span
                          style={{
                            color: tokens.textSubtle,
                            fontSize: 12,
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
                          margin: '5px 0 0 0',
                          marginLeft: defs.length > 1 ? 16 : 0,
                          padding: '0 0 0 10px',
                          borderLeft: `2px solid ${tokens.accentBorder}`,
                          fontSize: 12.5,
                          lineHeight: 1.5,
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
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
                  {synonyms.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 5 }}>
                      <span
                        style={{
                          fontSize: 10.5,
                          fontWeight: 600,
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
                              fontSize: 11.5,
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
                              fontSize: 11.5,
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
                          fontSize: 10.5,
                          fontWeight: 600,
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
                              fontSize: 11.5,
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
                              fontSize: 11.5,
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

        {audioError && (
          <div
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
            {audioError}
          </div>
        )}

        <div
          style={{
            marginTop: 12,
            paddingTop: 10,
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
              onClick={() => setExpanded((prev) => !prev)}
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

          {sourceUrl && (
            <a
              href={sourceUrl}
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
