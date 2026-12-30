import { useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { RotateCcw, Search } from 'lucide-react';
import {
  captionWords,
  choose,
  phraseIn,
  spanOf,
  type Caption,
  type Span,
} from '../services/captionService';
import { focusAdjacentSubtitleToken } from '../services/subtitleService';
import type { ThemeTokens } from '../styles/theme';

// The caption line as words that can be joined into a phrase. It stays in place
// while the card below loads, so a phrase can follow a single word.
export function CaptionStrip({
  tokens,
  caption,
  word,
  replaying,
  onReplay,
  onLookup,
}: {
  tokens: ThemeTokens;
  caption: Caption;
  word: string;
  replaying: boolean;
  onReplay: () => void;
  onLookup: (phrase: string) => void;
}) {
  const words = captionWords(caption.text);
  const [span, setSpan] = useState<Span | undefined>(() => spanOf(words, word));
  const line = useRef<HTMLDivElement>(null);
  const phrase = span ? phraseIn(words, span) : '';
  const fresh = phrase && phrase.toLowerCase() !== word.toLowerCase();
  const stop = span?.[0] ?? 0;
  const action: CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    minHeight: 34,
    padding: '0 12px',
    border: 'none',
    borderRadius: 9,
    background: tokens.surface,
    color: tokens.text,
    font: 'inherit',
    fontSize: 14,
    fontWeight: 650,
    cursor: 'pointer',
  };
  return (
    <div
      style={{
        padding: '10px 14px 12px',
        background: tokens.bookmarkBg,
        borderBottom: `1px solid ${tokens.borderSubtle}`,
      }}
    >
      <div
        ref={line}
        role="group"
        aria-label="Caption. Choose the first and last word of a phrase"
        style={{ display: 'flex', flexWrap: 'wrap', maxHeight: 84, overflowY: 'auto' }}
      >
        {words.map((token, i) => {
          const on = !!span && i >= span[0] && i <= span[1];
          return (
            <button
              key={i}
              type="button"
              aria-pressed={on}
              tabIndex={i === stop ? 0 : -1}
              autoFocus={!word && i === 0}
              onClick={() => setSpan(choose(span, i))}
              onKeyDown={(e) => {
                const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
                if (step && focusAdjacentSubtitleToken(line.current, e.currentTarget, step))
                  e.preventDefault();
              }}
              style={{
                padding: '3px 4px',
                border: 'none',
                borderRadius:
                  (on && i > span[0] ? '0 ' : '6px ') +
                  (on && i < span[1] ? '0 0 ' : '6px 6px ') +
                  (on && i > span[0] ? '0' : '6px'),
                background: on ? tokens.accent : 'transparent',
                color: on ? '#ffffff' : tokens.text,
                font: 'inherit',
                fontSize: 16,
                lineHeight: 1.35,
                cursor: 'pointer',
              }}
            >
              {token}
            </button>
          );
        })}
      </div>
      {(fresh || caption.start !== undefined) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
          {fresh && (
            <button
              type="button"
              onClick={() => onLookup(phrase)}
              style={{ ...action, background: tokens.accent, color: '#ffffff' }}
            >
              <Search size={15} /> Look up “{phrase}”
            </button>
          )}
          {caption.start !== undefined && (
            <button type="button" onClick={onReplay} style={action}>
              <RotateCcw size={15} /> {replaying ? 'Playing…' : 'Replay line'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
