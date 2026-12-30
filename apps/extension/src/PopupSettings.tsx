import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { accounts } from '../../../packages/account/src/account.ts';
import { openGloss, send } from './popupTools';
import type { ExtensionSettings } from './types/wordType';

function Choice<T extends string>({
  label,
  value,
  options,
  choose,
}: {
  label: string;
  value: T;
  options: Record<T, string>;
  choose: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend>{label}</legend>
      <div>
        {(Object.keys(options) as T[]).map((key) => (
          <label key={key}>
            <input type="radio" name={label} checked={value === key} onChange={() => choose(key)} />
            <span>{options[key]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// Only what changes how words are looked up and captured. The daily goal,
// backups and the wordbook itself are managed in the app.
export function PopupSettings({
  settings,
  change,
  clearHistory,
}: {
  settings: ExtensionSettings;
  change: (patch: Partial<ExtensionSettings>) => void;
  clearHistory: () => Promise<void>;
}) {
  const [cleared, setCleared] = useState<'ask' | 'done' | 'failed'>();
  const toggle = (label: string, on: boolean, patch: Partial<ExtensionSettings>) => (
    <label className="switch">
      {label}
      <input type="checkbox" role="switch" checked={on} onChange={() => change(patch)} />
    </label>
  );
  return (
    <div className="settings">
      <section>
        <h2>While you read</h2>
        {toggle('Show Pip when I select text', settings.showSelectionButton, {
          showSelectionButton: !settings.showSelectionButton,
        })}
        {toggle('Save the sentence with the word', settings.saveContextSentence !== false, {
          saveContextSentence: settings.saveContextSentence === false,
        })}
        {toggle('Let me recall words that are due', settings.reviewOnLookup !== false, {
          reviewOnLookup: settings.reviewOnLookup === false,
        })}
        <Choice
          label="Look up on double-click"
          value={settings.doubleClickMode}
          options={{ off: 'Off', alt: 'With Alt', always: 'Always' }}
          choose={(doubleClickMode) => change({ doubleClickMode })}
        />
      </section>
      <section>
        <h2>While you watch</h2>
        {toggle('Alt + click a subtitle word', settings.subtitleModeEnabled, {
          subtitleModeEnabled: !settings.subtitleModeEnabled,
        })}
        {settings.subtitleModeEnabled && (
          <p>
            Hold Alt (Option on Mac) to select captions. With no text selected, the lookup shortcut
            opens the current line.
          </p>
        )}
        {toggle('Pause while I look something up', settings.autoPauseVideo, {
          autoPauseVideo: !settings.autoPauseVideo,
        })}
      </section>
      <section>
        <h2>Look and sound</h2>
        <Choice
          label="Theme"
          value={settings.theme}
          options={{ auto: 'Auto', light: 'Light', dark: 'Dark' }}
          choose={(theme) => change({ theme })}
        />
        <Choice
          label="Text size"
          value={settings.fontSize ?? 'md'}
          options={{ sm: 'Small', md: 'Medium', lg: 'Large' }}
          choose={(fontSize) => change({ fontSize })}
        />
        <Choice
          label="Accent"
          value={settings.preferredAccent ?? 'any'}
          options={{ any: 'Any', us: 'US', uk: 'UK', au: 'AU' }}
          choose={(preferredAccent) => change({ preferredAccent })}
        />
      </section>
      {!accounts && (
        <section>
          <h2>Google Drive</h2>
          {toggle('Sync automatically', settings.autoSync === true, {
            autoSync: !settings.autoSync,
          })}
        </section>
      )}
      <div className="setting-links">
        <button onClick={() => openGloss(accounts ? 'account' : undefined)}>
          {accounts ? 'Account' : 'Sync'} and backups <ArrowUpRight aria-hidden="true" />
        </button>
        <button onClick={() => void send({ action: 'open_shortcuts' })}>Keyboard shortcuts</button>
        <button
          disabled={cleared === 'done'}
          onClick={() => {
            if (cleared !== 'ask') return setCleared('ask');
            clearHistory().then(
              () => setCleared('done'),
              () => setCleared('failed'),
            );
          }}
        >
          {cleared === 'ask'
            ? 'Clear all recent lookups?'
            : cleared === 'done'
              ? 'Recent lookups cleared'
              : cleared === 'failed'
                ? 'Could not clear. Try again'
                : 'Clear recent lookups'}
        </button>
      </div>
    </div>
  );
}
