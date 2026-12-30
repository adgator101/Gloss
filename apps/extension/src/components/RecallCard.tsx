import { userMessage } from '@gloss/core/errors';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { SavedReview } from '@gloss/core';
import { PipFace } from './PipFace';
import type { ThemeTokens } from '../styles/theme';

function ago(savedAt: number) {
  const days = Math.round((Date.now() - savedAt) / 86_400_000);
  return days < 1 ? 'recently' : days === 1 ? 'yesterday' : days + ' days ago';
}

// Shown before the definition of a saved word that is due. The meaning stays
// hidden until the reader asks for it, and skipping records nothing.
export function RecallCard({
  tokens,
  review,
  rate,
  skip,
}: {
  tokens: ThemeTokens;
  review: SavedReview;
  rate: (rating: 'again' | 'good', ms: number) => Promise<void>;
  skip: () => void;
}) {
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const began = useRef(0);
  const took = useRef(0);
  useEffect(() => {
    began.current = performance.now();
  }, []);

  async function answer(rating: 'again' | 'good') {
    setBusy(true);
    setError('');
    try {
      await rate(rating, took.current);
    } catch (cause) {
      setError(userMessage(cause, 'Could not save this review.'));
      setBusy(false);
    }
  }

  const button: CSSProperties = {
    flex: 1,
    minHeight: 44,
    border: `1px solid ${tokens.border}`,
    borderRadius: 10,
    background: tokens.surface,
    color: tokens.text,
    font: 'inherit',
    fontSize: 16,
    fontWeight: 700,
    cursor: 'pointer',
  };
  const primary: CSSProperties = {
    ...button,
    border: 'none',
    background: tokens.mode === 'dark' ? '#ffc233' : '#1b1d3f',
    color: tokens.mode === 'dark' ? '#1b1d3f' : '#ffffff',
  };
  return (
    <div style={{ padding: '14px 16px 16px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <PipFace size={44} />
        <div style={{ minWidth: 0 }}>
          <h2
            style={{
              margin: 0,
              fontSize: 25,
              fontWeight: 750,
              lineHeight: 1.15,
              overflowWrap: 'anywhere',
            }}
          >
            {review.word}
          </h2>
          <span style={{ fontSize: 14, color: tokens.textMuted }}>
            You saved this {ago(review.savedAt)}
          </span>
        </div>
      </div>
      {shown ? (
        <div role="status" style={{ margin: '14px 0' }}>
          <p style={{ margin: 0 }}>{review.definition}</p>
          {review.contextSentence && (
            <p style={{ margin: '8px 0 0', fontSize: 14, color: tokens.textMuted }}>
              “{review.contextSentence}”
            </p>
          )}
        </div>
      ) : (
        <p style={{ margin: '14px 0' }}>What does it mean here? Say it to yourself, then check.</p>
      )}
      {error && (
        <p role="alert" style={{ margin: '0 0 10px', fontSize: 14, color: tokens.danger }}>
          {error}
        </p>
      )}
      <div style={{ display: 'flex', gap: 10 }}>
        {shown ? (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void answer('again')}
              style={button}
            >
              I forgot
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void answer('good')}
              style={primary}
            >
              I knew it
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => {
              took.current = performance.now() - began.current;
              setShown(true);
            }}
            style={primary}
          >
            Show meaning
          </button>
        )}
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={skip}
        style={{
          display: 'block',
          margin: '10px auto 0',
          padding: '4px 8px',
          border: 'none',
          background: 'transparent',
          color: tokens.accentText,
          font: 'inherit',
          fontSize: 14,
          fontWeight: 650,
          cursor: 'pointer',
        }}
      >
        Skip to the full definition
      </button>
    </div>
  );
}
