import type { ThemeTokens } from '../styles/theme';
import { PipFace } from './PipFace';

// The answer to a right-click save, which has no card of its own to report in.
export function SaveNotice({
  tokens,
  word,
  ok,
  locked,
  onUnlock,
}: {
  tokens: ThemeTokens;
  word: string;
  ok: boolean;
  locked?: boolean;
  onUnlock: () => void;
}) {
  return (
    <div
      role="status"
      style={{
        position: 'fixed',
        right: 20,
        bottom: 20,
        zIndex: 2147483647,
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        maxWidth: 340,
        padding: '10px 16px 10px 12px',
        borderRadius: 14,
        border: `1px solid ${tokens.border}`,
        background: tokens.surface,
        color: tokens.text,
        boxShadow: tokens.shadow,
        font: '600 15px/1.4 system-ui, sans-serif',
        pointerEvents: 'auto',
      }}
    >
      <PipFace size={30} />
      <span>
        {ok
          ? `Saved “${word}”`
          : locked
            ? 'Open Gloss to check your connection, then save again.'
            : `Could not save “${word}”.`}
      </span>
      {locked && (
        <button
          type="button"
          onClick={onUnlock}
          style={{
            border: 'none',
            background: 'none',
            color: tokens.accentText,
            font: 'inherit',
            textDecoration: 'underline',
            cursor: 'pointer',
          }}
        >
          Open Gloss
        </button>
      )}
    </div>
  );
}
