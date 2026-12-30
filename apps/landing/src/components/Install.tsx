import { Dialog } from './Info';
import { ArrowUpRight, X } from 'lucide-react';
import { repo } from '../data/content';

export type Browser = 'Chrome' | 'Firefox';

export function BrowserIcon({ browser }: { browser: Browser }) {
  return <img width="23" height="23" alt="" src={`/${browser.toLowerCase()}.png`} />;
}

export function Install({
  browser,
  select,
  close,
}: {
  browser: Browser;
  select: (browser: Browser) => void;
  close: () => void;
}) {
  const firefox = browser === 'Firefox';
  return (
    <Dialog label="Installation guide" close={close}>
      <div className="install">
        <button aria-label="Close installation guide" className="icon close" onClick={close}>
          <X />
        </button>
        <div className="eyebrow">v0.0.1 beta</div>
        <h2 id="install-title">Install Gloss</h2>
        <div className="platforms">
          {(['Chrome', 'Firefox'] as const).map((name) => (
            <button key={name} aria-pressed={name === browser} onClick={() => select(name)}>
              <BrowserIcon browser={name} /> {name}
            </button>
          ))}
        </div>
        <ol>
          <li>
            Download <strong>gloss-{firefox && 'firefox-'}v0.0.1-beta.zip</strong> from GitHub Releases and
            unzip it.
          </li>
          {firefox ? (
            <>
              <li>
                In Firefox 140 or later, open <code>about:debugging#/runtime/this-firefox</code>.
              </li>
              <li>
                Click <strong>Load Temporary Add-on</strong> and select <code>manifest.json</code> in the
                extracted folder. Repeat after each browser restart.
              </li>
            </>
          ) : (
            <>
              <li>
                Open <code>chrome://extensions</code> and switch on <strong>Developer mode</strong>. For Edge
                or Brave, use <code>edge://extensions</code> or <code>brave://extensions</code>.
              </li>
              <li>
                Choose <strong>Load unpacked</strong> and select the extracted folder. Keep this folder in
                place.
              </li>
            </>
          )}
        </ol>
        <a className="btn" href={repo + '/releases'} target="_blank" rel="noreferrer">
          Open GitHub Releases <ArrowUpRight size={18} />
        </a>
      </div>
    </Dialog>
  );
}

export function InstallActions({ install }: { install: (browser: Browser) => void }) {
  return (
    <div className="actions">
      <button className="btn chrome" onClick={() => install('Chrome')}>
        <BrowserIcon browser="Chrome" /> Add to Chrome
      </button>
      <button className="btn firefox" onClick={() => install('Firefox')}>
        <BrowserIcon browser="Firefox" /> Add to Firefox
      </button>
    </div>
  );
}
