import { useState } from 'react';
import { Calendar, ExternalLink, Save, Trash2, X } from 'lucide-react';
import { getWordSRS, isDueForReview } from '../services/srsService';
import { isSafeHttpUrl } from '../services/wordService';
import type { ThemeTokens } from '../styles/theme';
import type { SavedWord } from '../types/wordType';

interface SavedWordEditorProps {
  word: SavedWord;
  tokens: ThemeTokens;
  onSave: (wordKey: string, patch: Partial<SavedWord>) => Promise<void> | void;
  onDelete: (wordKey: string) => Promise<void> | void;
  onClose: () => void;
}

function getDomainLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return 'Source';
  }
}

export const SavedWordEditor = ({
  word,
  tokens,
  onSave,
  onDelete,
  onClose,
}: SavedWordEditorProps) => {
  const [notes, setNotes] = useState(word.notes ?? '');
  const [tagsInput, setTagsInput] = useState((word.tags ?? []).join(', '));
  const [contextSentence, setContextSentence] = useState(word.contextSentence ?? '');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const srs = getWordSRS(word);
  const due = isDueForReview(word);
  const dueLabel =
    due ? 'Due now' : `Due ${new Date(srs.dueAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  const statusLabel =
    srs.status === 'mastered'
      ? 'Mastered'
      : srs.status === 'learning' || srs.status === 'relearning'
        ? 'Learning'
        : srs.status === 'review'
          ? 'Review'
          : 'New';

  const badgeColors =
    srs.status === 'mastered'
      ? { bg: tokens.masteredBg, color: tokens.mastered, border: tokens.masteredBorder }
      : due
        ? { bg: tokens.warningBg, color: tokens.warning, border: tokens.warningBorder }
        : { bg: tokens.infoBg, color: tokens.info, border: tokens.infoBorder };

  const safeSource = word.sourceUrl && isSafeHttpUrl(word.sourceUrl) ? word.sourceUrl : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setError(null);
    try {
      const parsedTags = Array.from(
        new Set(
          tagsInput
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, 10),
        ),
      );
      await onSave(word.word, {
        notes: notes.trim() || undefined,
        tags: parsedTags.length > 0 ? parsedTags : undefined,
        contextSentence: contextSentence.trim() || undefined,
        updatedAt: Date.now(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save changes.');
    } finally {
      setIsSaving(false);
    }
  };

  const labelStyle = {
    display: 'block',
    fontSize: 10.5,
    fontWeight: 700,
    letterSpacing: '0.05em',
    textTransform: 'uppercase' as const,
    color: tokens.textSubtle,
    marginBottom: 4,
  };

  const inputStyle = {
    width: '100%',
    borderRadius: 8,
    border: `1px solid ${tokens.border}`,
    background: tokens.surfaceAlt,
    color: tokens.text,
    fontSize: 12.5,
    padding: '7px 9px',
    lineHeight: 1.45,
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Edit saved word ${word.word}`}
      className="gloss-panel-enter"
      style={{
        borderRadius: 14,
        border: `1px solid ${tokens.accentBorder}`,
        background: tokens.surface,
        boxShadow: tokens.elevationMd,
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          padding: '11px 13px',
          borderBottom: `1px solid ${tokens.borderSubtle}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          background: tokens.surfaceAlt,
        }}
      >
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: tokens.text }}>
              {word.word}
            </h3>
            <span
              style={{
                fontSize: 10,
                fontWeight: 700,
                padding: '1px 6px',
                borderRadius: 9999,
                background: badgeColors.bg,
                color: badgeColors.color,
                border: `1px solid ${badgeColors.border}`,
              }}
            >
              {statusLabel}
            </span>
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              marginTop: 2,
              fontSize: 11,
              color: tokens.textMuted,
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <Calendar size={10} />
              <span>{dueLabel}</span>
            </span>
            {safeSource && (
              <a
                href={safeSource}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  color: tokens.accentText,
                  textDecoration: 'none',
                  fontWeight: 500,
                }}
              >
                <span>{getDomainLabel(safeSource)}</span>
                <ExternalLink size={10} />
              </a>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close editor"
          style={{
            border: 'none',
            background: 'transparent',
            color: tokens.textMuted,
            cursor: 'pointer',
            padding: 4,
            borderRadius: 6,
            display: 'inline-flex',
          }}
        >
          <X size={15} />
        </button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} style={{ padding: 13, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div>
          <label htmlFor={`gloss-notes-${word.word}`} style={labelStyle}>
            Notes
          </label>
          <textarea
            id={`gloss-notes-${word.word}`}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            placeholder="Mnemonic, nuance, or translation..."
            style={{ ...inputStyle, resize: 'vertical' }}
          />
        </div>

        <div>
          <label htmlFor={`gloss-tags-${word.word}`} style={labelStyle}>
            Tags (comma-separated)
          </label>
          <input
            id={`gloss-tags-${word.word}`}
            type="text"
            value={tagsInput}
            onChange={(e) => setTagsInput(e.target.value)}
            placeholder="movies, academic, verbs"
            style={inputStyle}
          />
        </div>

        <div>
          <label htmlFor={`gloss-ctx-${word.word}`} style={labelStyle}>
            Context sentence
          </label>
          <textarea
            id={`gloss-ctx-${word.word}`}
            value={contextSentence}
            onChange={(e) => setContextSentence(e.target.value)}
            rows={2}
            placeholder="Sentence where you saw this word..."
            style={{ ...inputStyle, resize: 'vertical' }}
          />
        </div>

        {error && (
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
            {error}
          </div>
        )}

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            paddingTop: 6,
            borderTop: `1px solid ${tokens.borderSubtle}`,
          }}
        >
          {confirmDelete ? (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <button
                type="button"
                onClick={() => void onDelete(word.word)}
                style={{
                  border: `1px solid ${tokens.dangerBorder}`,
                  background: tokens.dangerBg,
                  color: tokens.danger,
                  borderRadius: 7,
                  padding: '5px 9px',
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Confirm delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                style={{
                  border: `1px solid ${tokens.border}`,
                  background: tokens.surfaceAlt,
                  color: tokens.textSecondary,
                  borderRadius: 7,
                  padding: '5px 8px',
                  fontSize: 11.5,
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                Keep
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                border: 'none',
                background: 'transparent',
                color: tokens.danger,
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
                padding: '4px 6px',
                borderRadius: 6,
              }}
            >
              <Trash2 size={12} />
              <span>Delete</span>
            </button>
          )}

          <div style={{ display: 'inline-flex', gap: 6 }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                border: `1px solid ${tokens.border}`,
                background: tokens.surfaceAlt,
                color: tokens.textSecondary,
                borderRadius: 8,
                padding: '6px 10px',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                border: 'none',
                background: tokens.accent,
                color: '#ffffff',
                borderRadius: 8,
                padding: '6px 12px',
                fontSize: 12,
                fontWeight: 600,
                cursor: isSaving ? 'default' : 'pointer',
                opacity: isSaving ? 0.7 : 1,
              }}
            >
              <Save size={12} />
              <span>{isSaving ? 'Saving...' : 'Save'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
