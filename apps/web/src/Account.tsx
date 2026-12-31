import { ProfileEditor } from './ProfileEditor.tsx';
import type { SocialResult } from '@gloss/core/social';
import { AccountSecurity } from './AccountSecurity.tsx';
import { AccountProfile } from './accountProfile.ts';
import { ExtensionPairing } from './ExtensionPairing.tsx';
import { UserError, userMessage } from '@gloss/core/errors';
import { useContext, useEffect, useState } from 'react';
import { Download, LockKeyhole, LogOut, Pencil, ShieldCheck, Target, Upload } from 'lucide-react';
import {
  type learningProgress,
  decryptPractice,
  mergeHistory,
  mergeImport,
  mergePractice,
  mergeStats,
} from '@gloss/core';
import { accountApi } from '../../../packages/account/src/account.ts';
import { accessLibrary, legacyLibrary, embedded, type Library } from './library.ts';
import { Pip } from '../../../packages/mascot/src/Pip.tsx';
import { go, route } from './route.ts';
import { signOut } from './webSession.ts';

export function AccountControl({
  active,
  name,
  busy,
}: {
  active: boolean;
  name?: string;
  busy: boolean;
}) {
  const profile = useContext(AccountProfile);
  const initial = Array.from(name || profile?.email || 'G')[0].toUpperCase();
  return (
    <button
      className="account-button"
      aria-label="Account"
      aria-current={active ? 'page' : undefined}
      title="Account"
      disabled={busy}
      onClick={() => go('account')}
    >
      <b aria-hidden="true" data-initial-letter={initial} />
      <span>Account</span>
    </button>
  );
}

export function AccountPage({
  library,
  onChange,
  pending,
  setPending,
  progress,
  count,
  backup,
  restore,
  editGoal,
}: {
  library: Library;
  onChange: (next: Library) => void;
  pending: boolean;
  setPending: (value: boolean) => void;
  progress: ReturnType<typeof learningProgress>;
  count: number;
  backup: () => void;
  restore: () => void;
  editGoal: () => void;
}) {
  const profile = useContext(AccountProfile);
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState('');
  const [legacy, setLegacy] = useState<Library>();
  const [error, setError] = useState('');
  const name = library.account?.data.displayName;
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(''), 4500);
    return () => clearTimeout(timer);
  }, [status]);
  async function run(fn: () => Promise<void>) {
    setPending(true);
    setStatus('');
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(userMessage(err, 'Unable to reach Gloss.'));
    } finally {
      setPending(false);
    }
  }
  async function rename(value: string, shared?: string) {
    const account = library.account;
    if (!account) return;
    const displayName = value.trim() || undefined;
    const next = await accessLibrary({
      ...library,
      account: { ...account, data: { ...account.data, displayName } },
    });
    onChange(next);
    setEditing(false);
    if (shared) {
      try {
        const result = await accountApi<SocialResult>('friends', {
          owner: account.ownerId,
          change: { action: 'name', name: shared },
        });
        if (!result.ok) throw new UserError('Could not update Friends.');
      } catch (cause) {
        const reference = cause instanceof UserError ? cause.reference : undefined;
        throw new UserError(
          'Profile saved. Check your name in Friends under Privacy & nudges. We couldn’t confirm that update.',
          'unavailable',
          reference,
        );
      }
    }
    setStatus(shared ? 'Profile and Friends updated.' : 'Profile saved.');
  }
  async function migrate() {
    if (!legacy || !library.account) return;
    const account = library.account;
    const data = { ...account.data };
    if (legacy.legacy) {
      const previous = legacy.legacy;
      data.history = mergeHistory(data.history ?? [], previous.history, 50).filter(
        (item) => item.lookedUpAt > (data.meta.historyClearedAt ?? -1),
      );
      if (previous.settings) {
        data.settings = {
          ...previous.settings,
          ...data.settings,
          googleClientId: undefined,
          autoSync: false,
        };
        if (previous.settings.saveContextSentence === false)
          data.settings.saveContextSentence = false;
      }
    }
    const { merged } = mergeImport(library.savedWords, legacy.savedWords);
    const sessions = mergePractice(
      library.account?.data.practice ?? [],
      await decryptPractice(legacy.practiceVault),
    );
    const next = await accessLibrary(
      {
        ...library,
        account: { ...account, data },
        savedWords: merged,
        stats: mergeStats(library.stats, legacy.stats),
      },
      sessions,
    );
    onChange(next);
    setLegacy(undefined);
    setStatus('Imported. Your previous browser copy is unchanged.');
  }
  return (
    <div className="account-page" data-link={route() === 'link'}>
      <aside>
        <section className="card learner-card">
          <div className="learner-art">
            <Pip mood="happy" />
          </div>
          <div>
            <h2>{name || profile?.email.split('@')[0]}</h2>
            <p>{profile?.email}</p>
            {editing && library.account ? (
              <ProfileEditor
                owner={library.account.ownerId}
                initial={name}
                pending={pending}
                save={(value, shared) => void run(() => rename(value, shared))}
                cancel={() => setEditing(false)}
              />
            ) : (
              <button className="link-btn" disabled={pending} onClick={() => setEditing(true)}>
                <Pencil /> Edit profile
              </button>
            )}
          </div>
          <dl>
            <div>
              <dt>Level {progress.level}</dt>
              <dd>{progress.title}</dd>
            </div>
            <div>
              <dt>Words</dt>
              <dd>{count.toLocaleString()}</dd>
            </div>
            <div>
              <dt>Total XP</dt>
              <dd>{progress.xp.toLocaleString()}</dd>
            </div>
          </dl>
        </section>
        <section className="card account-block">
          <h2>
            <Target /> Daily goal
          </h2>
          <p>
            {progress.todayReviewed} of {library.stats.dailyGoal} reviews today
          </p>
          <button className="link-btn" onClick={editGoal} disabled={pending}>
            Edit daily goal
          </button>
        </section>
      </aside>
      <div className="account-stack">
        <ExtensionPairing busy={pending} run={run} />
        {!embedded && profile && <AccountSecurity owner={profile.id} />}
        <section className="card account-block">
          <h2>
            <ShieldCheck /> Wordbook &amp; backups
          </h2>
          <p>
            Gloss encrypts your words and progress before saving them to your account. Keep a
            separate copy with its own passphrase.
          </p>
          <div className="pair-actions">
            <button className="btn" disabled={pending} onClick={backup}>
              <Download /> Encrypted backup
            </button>
            <button className="btn" disabled={pending} onClick={restore}>
              <Upload /> Import file
            </button>
          </div>
          {!legacy ? (
            <button
              className="link-btn"
              disabled={pending}
              onClick={() =>
                void run(async () => {
                  const previous = await legacyLibrary();
                  if (
                    previous.savedWords.length ||
                    previous.practiceVault ||
                    previous.stats.totalReviews ||
                    previous.stats.totalLookups ||
                    previous.stats.updatedAt ||
                    previous.legacy?.settings ||
                    previous.legacy?.history.length
                  )
                    setLegacy(previous);
                  else setStatus('No previous wordbook found in this browser.');
                })
              }
            >
              Import previous browser data
            </button>
          ) : (
            <>
              <p>
                Merge {legacy.savedWords.filter((w) => !w.deletedAt).length} previous words, their
                notes and sources, review statistics and practice history
                {embedded ? ', lookup history and settings' : ''} into {profile?.email}? Only
                continue if this browser data belongs to you.
              </p>
              <button className="btn primary" disabled={pending} onClick={() => void run(migrate)}>
                Confirm import
              </button>
              <button className="link-btn" disabled={pending} onClick={() => setLegacy(undefined)}>
                Cancel import
              </button>
            </>
          )}
        </section>
        <section className="card account-block">
          <h2>
            <LockKeyhole /> {embedded ? 'Extension session' : 'Browser session'}
          </h2>
          <p>
            {embedded
              ? 'Signing out disconnects this extension. Your website session stays open.'
              : 'Lock this tab to require your passphrase again. Signing out also ends your web session in this browser.'}
          </p>
          <div className="pair-actions">
            {!embedded && (
              <button className="btn" disabled={pending} onClick={() => location.reload()}>
                Lock this tab
              </button>
            )}
            <button className="link-btn" disabled={pending} onClick={() => void run(signOut)}>
              <LogOut /> Sign out
            </button>
          </div>
        </section>
      </div>
      {status && (
        <p className="toast" role="status">
          {status}
        </p>
      )}
      {error && (
        <p className="toast" role="alert">
          {error}{' '}
          <button className="link-btn" onClick={() => setError('')}>
            Dismiss
          </button>
        </p>
      )}
    </div>
  );
}
