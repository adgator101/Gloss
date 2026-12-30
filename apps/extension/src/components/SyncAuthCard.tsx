import { useState } from 'react';
import {
  AlertCircle,
  Check,
  Cloud,
  CloudOff,
  Copy,
  KeyRound,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { ThemeTokens } from '../styles/theme';
import type { AuthState, SyncState } from '../types/wordType';

const GoogleGIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0 }}>
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
    />
  </svg>
);

function hasBundledGoogleClientId(): boolean {
  try {
    const raw = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    return typeof raw === 'string' && raw.trim().length > 0;
  } catch {
    return false;
  }
}

function getSafeRedirectUri(): string {
  try {
    return globalThis.chrome?.identity?.getRedirectURL?.() ?? '';
  } catch {
    return '';
  }
}

function getInitials(name?: string, email?: string): string {
  const source = (name || email || 'G').trim();
  const parts = source.split(/[\s.@_-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

function formatRelativeTime(timestamp?: number): string {
  if (!timestamp) return 'Not synced yet';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(timestamp).toLocaleDateString();
}

function getSyncBadgeStyle(
  status: SyncState['status'],
  tokens: ThemeTokens,
): { label: string; bg: string; color: string; border: string } {
  switch (status) {
    case 'syncing':
      return {
        label: 'Syncing',
        bg: tokens.infoBg,
        color: tokens.info,
        border: tokens.infoBorder,
      };
    case 'synced':
      return {
        label: 'Synced',
        bg: tokens.successBg,
        color: tokens.success,
        border: tokens.successBorder,
      };
    case 'offline':
      return {
        label: 'Offline',
        bg: tokens.warningBg,
        color: tokens.warning,
        border: tokens.warningBorder,
      };
    case 'conflict':
    case 'error':
      return {
        label: status === 'conflict' ? 'Conflict' : 'Error',
        bg: tokens.dangerBg,
        color: tokens.danger,
        border: tokens.dangerBorder,
      };
    case 'idle':
    default:
      return {
        label: 'Idle',
        bg: tokens.surfaceAlt,
        color: tokens.textMuted,
        border: tokens.border,
      };
  }
}

interface SyncAuthCardProps {
  tokens: ThemeTokens;
  authState: AuthState;
  syncState: SyncState;
  autoSync: boolean;
  googleClientId: string;
  isBusy: boolean;
  onSignIn: (clientId?: string) => void;
  onSignOut: () => void;
  onSyncNow: () => void;
  onToggleAutoSync: () => void;
  onSaveClientId: (clientId: string) => void;
}

export const SyncAuthCard = ({
  tokens,
  authState,
  syncState,
  autoSync,
  googleClientId,
  isBusy,
  onSignIn,
  onSignOut,
  onSyncNow,
  onToggleAutoSync,
  onSaveClientId,
}: SyncAuthCardProps) => {
  const [clientIdDraft, setClientIdDraft] = useState<string | null>(null);
  const [showSetup, setShowSetup] = useState(
    () => !authState.configuredClientId && !googleClientId && !hasBundledGoogleClientId(),
  );
  const [copiedRedirect, setCopiedRedirect] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  const effectiveClientIdDraft = clientIdDraft ?? googleClientId;
  const redirectUri = getSafeRedirectUri();
  const isSignedIn = authState.status === 'signed_in' && Boolean(authState.user);
  const isSigningIn = authState.status === 'signing_in' || isBusy;
  const syncBadge = getSyncBadgeStyle(syncState.status, tokens);
  const envConfigured = Boolean(authState.configuredClientId || hasBundledGoogleClientId());
  const hasAnyClientId = Boolean(
    effectiveClientIdDraft.trim() || googleClientId.trim() || envConfigured,
  );

  const handleCopyRedirect = () => {
    if (!redirectUri) return;
    navigator.clipboard
      ?.writeText(redirectUri)
      .then(() => {
        setCopiedRedirect(true);
        setTimeout(() => setCopiedRedirect(false), 1600);
      })
      .catch(() => {});
  };

  if (isSignedIn && authState.user) {
    const user = authState.user;
    return (
      <section
        aria-label="Google Account and Cloud Sync"
        style={{
          borderRadius: 14,
          border: `1px solid ${tokens.border}`,
          background: tokens.surface,
          boxShadow: tokens.elevationSm,
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: '12px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            borderBottom: `1px solid ${tokens.borderSubtle}`,
          }}
        >
          {user.picture && !avatarFailed ? (
            <img
              src={user.picture}
              alt=""
              onError={() => setAvatarFailed(true)}
              style={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                objectFit: 'cover',
                border: `1px solid ${tokens.border}`,
                flexShrink: 0,
              }}
            />
          ) : (
            <div
              aria-hidden="true"
              style={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                background: tokens.accentSoft,
                border: `1px solid ${tokens.accentBorder}`,
                color: tokens.accentText,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 13,
                fontWeight: 700,
                flexShrink: 0,
              }}
            >
              {getInitials(user.name, user.email)}
            </div>
          )}

          <div style={{ minWidth: 0, flex: 1 }}>
            <div
              style={{
                fontSize: 13,
                fontWeight: 700,
                color: tokens.text,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {user.name || 'Google Account'}
            </div>
            <div
              style={{
                fontSize: 11.5,
                color: tokens.textMuted,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {user.email}
            </div>
          </div>

          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '3px 8px',
              borderRadius: 9999,
              background: syncBadge.bg,
              border: `1px solid ${syncBadge.border}`,
              color: syncBadge.color,
              fontSize: 10.5,
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            {syncState.status === 'syncing' ? (
              <Loader2 size={10} className="animate-spin" />
            ) : syncState.status === 'offline' ? (
              <CloudOff size={10} />
            ) : (
              <Cloud size={10} />
            )}
            <span>{syncBadge.label}</span>
          </span>
        </div>

        <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <span style={{ fontSize: 11.5, color: tokens.textMuted }}>
              Drive App Data &middot; {formatRelativeTime(syncState.lastSyncedAt)}
            </span>
            <button
              type="button"
              onClick={onSyncNow}
              disabled={syncState.status === 'syncing' || isBusy}
              className="gloss-interactive"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '5px 10px',
                borderRadius: 8,
                border: `1px solid ${tokens.accentBorder}`,
                background: tokens.accentSoft,
                color: tokens.accentText,
                fontSize: 11.5,
                fontWeight: 600,
                cursor: syncState.status === 'syncing' || isBusy ? 'default' : 'pointer',
                opacity: syncState.status === 'syncing' || isBusy ? 0.65 : 1,
              }}
            >
              <RefreshCw
                size={12}
                className={syncState.status === 'syncing' ? 'animate-spin' : undefined}
              />
              <span>{syncState.status === 'syncing' ? 'Syncing...' : 'Sync now'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              void chrome.tabs.create({ url: chrome.runtime.getURL('studio/index.html#sync') })
            }
            style={{
              display: 'flex',
              gap: 6,
              alignItems: 'center',
              color: tokens.accentText,
              background: tokens.accentSoft,
              borderRadius: 8,
              padding: 8,
              cursor: 'pointer',
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            <ShieldCheck size={15} /> Manage Drive encryption in Studio
          </button>
          {syncState.lastError && (
            <div
              role="alert"
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 6,
                padding: '7px 9px',
                borderRadius: 8,
                background: tokens.dangerBg,
                border: `1px solid ${tokens.dangerBorder}`,
                color: tokens.danger,
                fontSize: 11.5,
                lineHeight: 1.4,
              }}
            >
              <AlertCircle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{syncState.lastError}</span>
            </div>
          )}

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingTop: 8,
              borderTop: `1px solid ${tokens.borderSubtle}`,
            }}
          >
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: tokens.text }}>Auto-sync</div>
              <div style={{ fontSize: 11, color: tokens.textSubtle }}>
                Uploads are readable by Drive until you enable encryption in Studio.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoSync}
              aria-label="Toggle automatic cloud sync"
              onClick={onToggleAutoSync}
              style={{
                position: 'relative',
                width: 36,
                height: 20,
                borderRadius: 9999,
                border: 'none',
                padding: 2,
                background: autoSync ? tokens.accent : tokens.surfaceHover,
                cursor: 'pointer',
                transition: 'background 0.16s ease',
                flexShrink: 0,
              }}
            >
              <span
                style={{
                  display: 'block',
                  width: 16,
                  height: 16,
                  borderRadius: '50%',
                  background: '#ffffff',
                  boxShadow: '0 1px 3px rgba(15, 23, 42, 0.28)',
                  transform: autoSync ? 'translateX(16px)' : 'translateX(0)',
                  transition: 'transform 0.16s cubic-bezier(0.16, 1, 0.3, 1)',
                }}
              />
            </button>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              paddingTop: 8,
              borderTop: `1px solid ${tokens.borderSubtle}`,
            }}
          >
            <span style={{ fontSize: 10.5, color: tokens.textSubtle, lineHeight: 1.35 }}>
              Disconnecting keeps your local words on this device.
            </span>
            {confirmSignOut ? (
              <div style={{ display: 'inline-flex', gap: 4, flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => setConfirmSignOut(false)}
                  style={{
                    border: `1px solid ${tokens.border}`,
                    background: tokens.surfaceAlt,
                    color: tokens.textSecondary,
                    borderRadius: 7,
                    padding: '4px 8px',
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmSignOut(false);
                    onSignOut();
                  }}
                  style={{
                    border: `1px solid ${tokens.dangerBorder}`,
                    background: tokens.dangerBg,
                    color: tokens.danger,
                    borderRadius: 7,
                    padding: '4px 8px',
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Sign out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmSignOut(true)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  border: `1px solid ${tokens.border}`,
                  background: tokens.surfaceAlt,
                  color: tokens.textSecondary,
                  borderRadius: 7,
                  padding: '4px 9px',
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <LogOut size={11} />
                <span>Sign out</span>
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }

  // Signed-out view
  return (
    <section
      aria-label="Cloud Sync Sign-In"
      style={{
        borderRadius: 14,
        border: `1px solid ${tokens.border}`,
        background: tokens.surface,
        boxShadow: tokens.elevationSm,
        padding: '13px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        <div
          style={{
            width: 34,
            height: 34,
            borderRadius: 10,
            background: tokens.accentSoft,
            border: `1px solid ${tokens.accentBorder}`,
            color: tokens.accentText,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <Cloud size={17} />
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: tokens.text }}>
            Google Cloud Sync
          </div>
          <div style={{ fontSize: 11.5, color: tokens.textMuted, lineHeight: 1.4, marginTop: 1 }}>
            Optional backup across devices in your private Google Drive app folder.
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => {
          const trimmed = effectiveClientIdDraft.trim();
          if (trimmed && trimmed !== googleClientId) {
            onSaveClientId(trimmed);
            setClientIdDraft(null);
          }
          onSignIn(trimmed || undefined);
        }}
        disabled={isSigningIn}
        className="gloss-interactive"
        style={{
          width: '100%',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 9,
          padding: '8px 12px',
          borderRadius: 10,
          border: `1px solid ${tokens.border}`,
          background: tokens.mode === 'dark' ? '#f8fafc' : '#ffffff',
          color: '#0f172a',
          fontSize: 13,
          fontWeight: 600,
          cursor: isSigningIn ? 'default' : 'pointer',
          boxShadow: tokens.elevationSm,
          opacity: isSigningIn ? 0.72 : 1,
        }}
      >
        {isSigningIn ? <Loader2 size={15} className="animate-spin" /> : <GoogleGIcon size={16} />}
        <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
      </button>

      {authState.error && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 6,
            padding: '7px 9px',
            borderRadius: 8,
            background: tokens.dangerBg,
            border: `1px solid ${tokens.dangerBorder}`,
            color: tokens.danger,
            fontSize: 11.5,
            lineHeight: 1.4,
          }}
        >
          <AlertCircle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{authState.error}</span>
        </div>
      )}

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 11,
          color: tokens.textSubtle,
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <ShieldCheck size={12} color={tokens.success} />
          <span>No developer server &middot; appDataFolder only</span>
        </span>
        <button
          type="button"
          onClick={() => setShowSetup((prev) => !prev)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            border: 'none',
            background: 'transparent',
            color: tokens.accentText,
            fontSize: 11,
            fontWeight: 600,
            cursor: 'pointer',
            padding: 0,
          }}
        >
          <KeyRound size={11} />
          <span>{showSetup ? 'Hide setup' : 'OAuth setup'}</span>
        </button>
      </div>

      {showSetup && (
        <div
          style={{
            padding: '10px 10px',
            borderRadius: 10,
            background: tokens.surfaceAlt,
            border: `1px solid ${tokens.borderSubtle}`,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ fontSize: 11, color: tokens.textMuted, lineHeight: 1.4 }}>
            {hasAnyClientId
              ? 'Optional: override the bundled OAuth 2.0 Client ID with your own Google Cloud Web client.'
              : 'Enter your Google Cloud OAuth 2.0 Client ID to enable sync for this build.'}
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            <input
              type="text"
              value={effectiveClientIdDraft}
              onChange={(e) => setClientIdDraft(e.target.value)}
              placeholder="123456-abc.apps.googleusercontent.com"
              aria-label="Google OAuth Client ID"
              style={{
                flex: 1,
                minWidth: 0,
                padding: '6px 8px',
                borderRadius: 7,
                border: `1px solid ${tokens.border}`,
                background: tokens.surface,
                color: tokens.text,
                fontSize: 11.5,
              }}
            />
            <button
              type="button"
              onClick={() => {
                onSaveClientId(effectiveClientIdDraft.trim());
                setClientIdDraft(null);
              }}
              style={{
                border: `1px solid ${tokens.accentBorder}`,
                background: tokens.accentSoft,
                color: tokens.accentText,
                borderRadius: 7,
                padding: '5px 10px',
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              Save
            </button>
          </div>

          {redirectUri && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '5px 8px',
                borderRadius: 7,
                background: tokens.surface,
                border: `1px solid ${tokens.border}`,
              }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 9.5, fontWeight: 700, color: tokens.textSubtle }}>
                  AUTHORIZED REDIRECT URI
                </div>
                <div
                  style={{
                    fontSize: 10.5,
                    color: tokens.textSecondary,
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, monospace',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {redirectUri}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyRedirect}
                aria-label="Copy redirect URI"
                title="Copy redirect URI"
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: copiedRedirect ? tokens.success : tokens.accentText,
                  cursor: 'pointer',
                  padding: 4,
                  display: 'inline-flex',
                  flexShrink: 0,
                }}
              >
                {copiedRedirect ? <Check size={13} /> : <Copy size={13} />}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
