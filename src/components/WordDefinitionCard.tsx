import { useState } from 'react';
import { ExternalLink, Volume2, X } from 'lucide-react';
import { getAudioUrl, getPhoneticText, isSafeHttpUrl } from '../services/wordService';
import { S } from '../styles/tooltipStyles';
import type { DictionaryResponse } from '../types/wordType';

const MAX_MEANINGS = 3;
const MAX_SYNONYMS = 4;

export const Skeleton = () => (
  <>
    <div style={S.header}>
      <div style={{ flex: 1 }}>
        <div style={S.skeletonBar('140px', 24, 8)} />
        <div style={S.skeletonBar('80px', 14)} />
      </div>
      <div
        style={{
          ...S.iconBtn,
          background: '#f1f5f9',
          animation: 'we-pulse 1.5s ease-in-out infinite',
        }}
      />
    </div>
    <div style={S.body}>
      <div style={S.skeletonBar('62px', 20, 12)} />
      <div style={S.skeletonBar('100%', 14, 7)} />
      <div style={S.skeletonBar('90%', 14, 7)} />
      <div style={S.skeletonBar('75%', 14, 14)} />
      <div style={{ ...S.example, borderColor: '#e2e8f0' }}>
        <div style={S.skeletonBar('95%', 12, 6)} />
        <div style={S.skeletonBar('68%', 12)} />
      </div>
    </div>
  </>
);

interface WordDefinitionCardProps {
  isLoading?: boolean;
  wordData: DictionaryResponse | null;
  errorMessage?: string | null;
  audioError?: string | null;
  onClose?: () => void;
  playAudio?: (url: string) => void;
  playingAudio?: boolean;
  maxBodyHeight?: number;
}

export const WordDefinitionCard = ({
  isLoading,
  wordData,
  errorMessage,
  audioError,
  onClose,
  playAudio,
  playingAudio,
  maxBodyHeight,
}: WordDefinitionCardProps) => {
  const [closeHover, setCloseHover] = useState(false);
  const [playHover, setPlayHover] = useState(false);

  if (isLoading) {
    return <Skeleton />;
  }

  if (errorMessage) {
    return (
      <>
        <div style={S.header}>
          <div style={{ minWidth: 0 }}>
            <h2 style={S.wordTitle}>Gloss</h2>
          </div>
          {onClose && (
            <div style={S.iconGroup}>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                title="Close (Esc)"
                onMouseEnter={() => setCloseHover(true)}
                onMouseLeave={() => setCloseHover(false)}
                style={{
                  ...S.iconBtn,
                  background: closeHover ? '#f1f5f9' : 'transparent',
                  color: closeHover ? '#334155' : '#94a3b8',
                }}
              >
                <X size={16} />
              </button>
            </div>
          )}
        </div>
        <div style={{ ...S.body, maxHeight: maxBodyHeight }}>
          <p style={S.definition}>{errorMessage}</p>
        </div>
      </>
    );
  }

  if (!wordData) return null;

  if (!Array.isArray(wordData)) {
    return (
      <>
        <div style={S.header}>
          <div style={{ minWidth: 0 }}>
            <h2 style={S.wordTitle}>{wordData.title}</h2>
          </div>
          {onClose && (
            <div style={S.iconGroup}>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                title="Close (Esc)"
                onMouseEnter={() => setCloseHover(true)}
                onMouseLeave={() => setCloseHover(false)}
                style={{
                  ...S.iconBtn,
                  background: closeHover ? '#f1f5f9' : 'transparent',
                  color: closeHover ? '#334155' : '#94a3b8',
                }}
              >
                <X size={16} />
              </button>
            </div>
          )}
        </div>
        <div style={{ ...S.body, maxHeight: maxBodyHeight }}>
          <p style={S.definition}>{wordData.message}</p>
          {wordData.resolution && (
            <blockquote style={{ ...S.example, marginTop: 10 }}>{wordData.resolution}</blockquote>
          )}
        </div>
      </>
    );
  }

  if (wordData.length === 0) return null;

  const entry = wordData[0];
  const phoneticText = getPhoneticText(entry);
  const audioUrl = getAudioUrl(entry);
  const meanings = (entry.meanings ?? []).slice(0, MAX_MEANINGS);
  const rawSourceUrl = entry.sourceUrls?.[0];
  const sourceUrl = rawSourceUrl && isSafeHttpUrl(rawSourceUrl) ? rawSourceUrl : null;

  return (
    <>
      <div style={S.header}>
        <div style={{ minWidth: 0 }}>
          <h2 style={S.wordTitle}>{entry.word}</h2>
          {phoneticText && <span style={S.phonetic}>{phoneticText}</span>}
        </div>

        <div style={S.iconGroup}>
          {audioUrl && playAudio && (
            <button
              type="button"
              onClick={() => playAudio(audioUrl)}
              disabled={playingAudio}
              aria-label={playingAudio ? 'Playing pronunciation' : 'Play pronunciation'}
              title={playingAudio ? 'Playing...' : 'Play pronunciation'}
              onMouseEnter={() => setPlayHover(true)}
              onMouseLeave={() => setPlayHover(false)}
              style={{
                ...S.iconBtn,
                background: playingAudio ? '#dbeafe' : playHover ? '#2563eb' : '#eff6ff',
                color: playingAudio ? '#2563eb' : playHover ? '#ffffff' : '#2563eb',
                cursor: playingAudio ? 'default' : 'pointer',
                opacity: playingAudio ? 0.85 : 1,
              }}
            >
              <Volume2 size={16} />
            </button>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              title="Close (Esc)"
              onMouseEnter={() => setCloseHover(true)}
              onMouseLeave={() => setCloseHover(false)}
              style={{
                ...S.iconBtn,
                background: closeHover ? '#f1f5f9' : 'transparent',
                color: closeHover ? '#334155' : '#94a3b8',
              }}
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      <div style={{ ...S.body, maxHeight: maxBodyHeight }}>
        {meanings.map((meaning, idx) => {
          const primaryDef = meaning.definitions?.[0];
          const synonyms = (
            meaning.synonyms?.length ? meaning.synonyms : primaryDef?.synonyms ?? []
          ).slice(0, MAX_SYNONYMS);

          return (
            <div key={`${meaning.partOfSpeech}-${idx}`} style={idx > 0 ? S.meaningBlock : undefined}>
              <span style={S.posPill}>{meaning.partOfSpeech}</span>
              {primaryDef && (
                <>
                  <p style={S.definition}>{primaryDef.definition}</p>
                  {primaryDef.example && (
                    <blockquote style={S.example}>&ldquo;{primaryDef.example}&rdquo;</blockquote>
                  )}
                </>
              )}
              {synonyms.length > 0 && (
                <div style={S.synonymsRow}>
                  <span style={S.synonymsLabel}>Similar:</span>
                  {synonyms.map((syn) => (
                    <span key={syn} style={S.synonymPill}>
                      {syn}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {audioError && <div style={S.errorNotice}>{audioError}</div>}

        {sourceUrl && (
          <div style={S.sourceRow}>
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={S.sourceLink}
            >
              <span>Source</span>
              <ExternalLink size={11} />
            </a>
          </div>
        )}
      </div>
    </>
  );
};
