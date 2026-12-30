import { tooltip } from './tooltip.ts';
import { resolve, join } from 'node:path';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import test from 'node:test';
import type { SavedWord } from '@gloss/core';
import { chromium, expect, type Worker } from '@playwright/test';
import { accessibilityIssues } from './accessibility.ts';

function extensionContext(extension = resolve('apps/extension/dist')) {
  return chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    chromiumSandbox: !process.env.CI,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
}

// Chromium's headless shortcuts don't reach chrome.commands. Intercept the
// registered handler in a temporary copy, leaving the packaged worker intact.
async function withCommands() {
  const dir = mkdtempSync(join(tmpdir(), 'gloss-commands-'));
  cpSync(resolve('apps/extension/dist'), dir, { recursive: true });
  const file = join(dir, 'background.js');
  writeFileSync(
    file,
    `
    const commands = chrome.commands.onCommand;
    const add = commands.addListener.bind(commands);
    commands.addListener = fn => { globalThis.runCommand = fn; add(fn); };
  ` + readFileSync(file, 'utf8'),
  );
  try {
    const context = await extensionContext(dir);
    context.once('close', () => rmSync(dir, { recursive: true, force: true }));
    return context;
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

async function shortcut(worker: Worker) {
  await worker.evaluate(() =>
    (
      globalThis as typeof globalThis & {
        runCommand: (command: string) => Promise<void>;
      }
    ).runCommand('trigger_popup'),
  );
}

test(
  'Chromium MV3 shares progress with the app and keeps sign-in in session storage',
  { timeout: 45_000 },
  async () => {
    const context = await extensionContext();
    try {
      context.setDefaultTimeout(6_000);
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const origin = new URL(worker.url()).host;
      const popup = await context.newPage();
      await popup.emulateMedia({ reducedMotion: 'reduce' });
      const errors: string[] = [];
      context.on('weberror', (event) => errors.push(event.error().message));
      await popup.setViewportSize({ width: 400, height: 600 });
      await popup.goto(`chrome-extension://${origin}/index.html`);
      await popup.getByTitle('Open Gloss', { exact: true }).waitFor();
      await expect(popup.getByRole('heading', { name: 'Pick a word on any page' })).toBeVisible();
      expect(await accessibilityIssues(popup)).toEqual([]);
      const opened = context.waitForEvent('page');
      await popup.getByTitle('Open Gloss', { exact: true }).click();
      const studio = await opened;
      await expect(studio.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
      await worker.evaluate(() =>
        chrome.storage.local.set({
          savedWords: [
            {
              word: 'crescent',
              definition: 'A curved shape.',
              phonetic: null,
              partOfSpeech: 'noun',
              savedAt: Date.now(),
              contextSentence: 'A crescent moon rose.',
            },
          ],
          settings: { dailyReviewGoal: 5 },
        }),
      );
      await expect(studio.getByRole('button', { name: 'Practice crescent' })).toBeVisible();
      await studio.getByRole('button', { name: 'Start practice' }).click();
      await expect(studio.getByRole('heading', { name: 'crescent', exact: true })).toBeVisible();
      await expect(studio.locator('.word-focus mark')).toHaveText('crescent');
      const launcher = popup.getByRole('region', { name: 'Practice', exact: true });
      await expect(launcher.getByRole('heading')).toHaveText('1 new word');
      const launched = context.waitForEvent('page');
      await launcher.getByRole('button', { name: 'Start practice' }).click();
      const focused = await launched;
      await expect(focused.getByRole('heading', { name: 'crescent', exact: true })).toBeVisible();
      await expect(focused.getByRole('heading', { level: 1 })).toHaveText('Word 1 of 1');
      await expect(focused.getByRole('navigation')).toHaveCount(0);
      expect(focused.url()).not.toContain('crescent');
      await focused.keyboard.press('Escape');
      await expect(focused.getByRole('heading', { level: 1 })).toHaveText('Practice');
      await focused.close();
      await expect(studio.getByRole('progressbar', { name: 'Daily review goal' })).toHaveAttribute(
        'max',
        '5',
      );
      await studio.getByRole('button', { name: 'Drive sync' }).click();
      const signIn = studio.getByRole('button', { name: 'Sign in with Google' });
      await expect(signIn).toBeVisible();
      // The icon styles of the top bar once squeezed the buttons in its dialogs.
      expect((await signIn.boundingBox())!.width).toBeGreaterThan(150);
      await studio.getByRole('button', { name: 'Close', exact: true }).click();

      // Verify that bundled Studio is allowed to read account status but cannot
      // perform popup-only operations, even when both are open as normal tabs.
      const denied = await studio.evaluate(async () => {
        try {
          return await chrome.runtime.sendMessage({ action: 'get_stats' });
        } catch {
          return undefined;
        }
      });
      expect(denied).toBeFalsy();
      const allowed = await popup.evaluate(() =>
        chrome.runtime.sendMessage({ action: 'get_stats' }),
      );
      expect(allowed.ok).toBe(true);

      await studio.locator('nav a[href="#today"]').click();
      await studio.getByRole('button', { name: 'Edit daily goal' }).click();
      await studio.getByLabel('Reviews per day').fill('15');
      await studio.getByRole('button', { name: 'Save goal' }).click();
      await popup.bringToFront();
      await expect(launcher).toContainText('0 of 15 reviews today');
      expect(await accessibilityIssues(popup)).toEqual([]);
      const typing = await context.newPage();
      await typing.goto(`chrome-extension://${origin}/studio/index.html#typing`);
      await typing.getByLabel('Your answer').fill('crescent');
      await typing.getByRole('button', { name: 'Check answer' }).click();
      await expect(typing.getByRole('dialog').getByRole('status')).toContainText('+15 XP');
      await typing.getByRole('button', { name: 'See results' }).click();
      await typing.getByRole('button', { name: 'Done' }).click();
      await expect(studio.getByRole('banner')).toContainText('15 XP');
      await popup.bringToFront();
      await expect(launcher.getByRole('heading')).toHaveText('You’re caught up');
      const extra = context.waitForEvent('page');
      await launcher.getByRole('button', { name: 'Practice early' }).click();
      const early = await extra;
      await expect(early.getByRole('heading', { level: 1 })).toHaveText('Word 1 of 1');
      expect(early.url()).not.toContain('crescent');
      await early.close();
      await popup.bringToFront();
      await expect(popup.getByRole('banner')).toContainText('15 XP');
      await expect(launcher).toContainText('1 of 15 reviews today');
      const local = await worker.evaluate(() =>
        chrome.storage.local.get(['glossLearningStats', 'glossPracticeVault', 'savedWords']),
      );
      expect(local.glossLearningStats).toMatchObject({
        totalReviews: 1,
        correctReviews: 1,
        dailyGoal: 15,
      });
      expect(local.glossPracticeVault).not.toContain('crescent');

      // A word that has come due is counted but never printed.
      await worker.evaluate(async () => {
        const { savedWords } = await chrome.storage.local.get('savedWords');
        await chrome.storage.local.set({
          savedWords: (savedWords as SavedWord[]).map((word) => ({
            ...word,
            srs: { ...word.srs!, dueAt: Date.now() - 1000 },
          })),
        });
      });
      await expect(launcher.getByRole('heading')).toHaveText('1 word to recall');
      await expect(popup.getByRole('main')).not.toContainText('crescent');

      await popup.getByRole('button', { name: 'Settings' }).click();
      expect(await accessibilityIssues(popup)).toEqual([]);
      await popup.getByText('Dark', { exact: true }).click();
      await expect(popup.locator('.popup')).toHaveAttribute('data-theme', 'dark');
      expect(await accessibilityIssues(popup)).toEqual([]);
      await popup.getByRole('button', { name: 'Back', exact: true }).click();
      expect(await accessibilityIssues(popup)).toEqual([]);

      await worker.evaluate(() =>
        chrome.storage.session.set({
          glossAuthToken: {
            accessToken: 'temporary-fixture-token',
            expiresAt: Date.now() + 600_000,
          },
          glossAuthState: {
            status: 'signed_in',
            user: { id: 'fixture', email: 'fixture@example.org' },
          },
        }),
      );
      await studio.bringToFront();
      await studio.getByRole('button', { name: 'Drive sync' }).click();
      await expect(studio.getByText('fixture@example.org')).toBeVisible();
      expect(
        await worker.evaluate(() => chrome.storage.local.get(['glossAuthState', 'glossAuthToken'])),
      ).toEqual({});
      await studio.getByRole('button', { name: 'Close', exact: true }).click();
      await worker.evaluate(() => chrome.storage.session.clear());
      await studio.getByRole('button', { name: 'Drive sync' }).click();
      await expect(studio.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  },
);

test(
  'a selected word travels from a page to the app, and private captures omit context',
  { timeout: 30_000 },
  async () => {
    const context = await extensionContext();
    try {
      context.setDefaultTimeout(6_000);
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const origin = 'chrome-extension://' + new URL(worker.url()).host;
      // Use the production content script, messaging, normalizer and storage.
      // Substitute only a local document and a deterministic dictionary response.
      await context.route('https://reader.example/**', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><title>Evening notes</title>
      <p style="margin: 120px;font-size:24px">A <span>crescent</span> moon rose.</p>
      <p style="margin: 120px;font-size:24px">It cast a <span>sliver</span> of light.</p>`,
        }),
      );
      await worker.evaluate(() => {
        globalThis.fetch = async (input) => {
          const url = String(input);
          if (
            !/^https:\/\/api\.dictionaryapi\.dev\/api\/v2\/entries\/en\/(crescent|sliver)$/.test(
              url,
            )
          ) {
            throw new Error('Only the selected word should reach the dictionary');
          }
          const word = url.split('/').at(-1);
          return Response.json([
            {
              word,
              meanings: [
                {
                  partOfSpeech: 'noun',
                  definitions: [
                    { definition: word === 'crescent' ? 'A curved shape.' : 'A thin slice.' },
                  ],
                },
              ],
            },
          ]);
        };
      });
      const reader = await context.newPage();
      const popup = await context.newPage();
      const studio = await context.newPage();
      await popup.goto(origin + '/index.html');
      await studio.goto(origin + '/studio/index.html');
      await reader.goto('https://reader.example/chapter');
      await reader.locator('#gloss-extension-host').waitFor({ state: 'attached' });
      async function saveSelection(word: string) {
        await reader.bringToFront();
        await reader.getByText(word, { exact: true }).dblclick();
        const press = await tooltip(reader);
        await press('Explain selected text with Gloss');
        await press('Save word', false);
        await reader.evaluate(() =>
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true })),
        );
        await press('Save word');
        await press('Remove', false);
        await press('Close');
        // Daily recall can hide the selected word on Today.
        await studio.getByRole('link', { name: 'Wordbook', exact: true }).click();
        await studio
          .getByRole('group', { name: 'Your words' })
          .getByRole('button', { name: new RegExp('^' + word + '(,| |$)') })
          .click();
        await studio.getByRole('button', { name: 'Practice word', exact: true }).click();
        await expect(studio.getByRole('heading', { name: word, exact: true })).toBeVisible();
      }
      await saveSelection('crescent');
      await studio.bringToFront();
      await expect(studio.locator('.word-focus blockquote')).toContainText('A crescent moon rose.');
      await expect(studio.locator('.word-focus .word-origin')).not.toContainText('Evening notes');
      await studio.getByRole('button', { name: 'Edit word', exact: true }).click();
      await expect(studio.getByLabel('Context sentence')).toHaveValue('A crescent moon rose.');
      await expect(studio.getByRole('link', { name: 'Evening notes' })).toHaveAttribute(
        'href',
        'https://reader.example/chapter',
      );
      await studio.getByRole('button', { name: 'Close', exact: true }).click();
      await popup.bringToFront();
      await popup.getByRole('button', { name: 'Settings' }).click();
      const capture = popup.getByRole('switch', { name: 'Save the sentence with the word' });
      await capture.click();
      await expect(capture).not.toBeChecked();
      await studio.locator('nav a[href="#today"]').click();
      await saveSelection('sliver');
      await expect(studio.locator('.word-focus .word-origin')).not.toContainText('Evening notes');
      await expect(studio.locator('.word-focus blockquote')).toHaveCount(0);
      const storage = await worker.evaluate(() =>
        chrome.storage.local.get(['savedWords', 'glossLearningStats', 'glossHistoryEntries']),
      );
      expect(storage.glossLearningStats).toMatchObject({
        totalLookups: 2,
        streakDays: 1,
        totalReviews: 0,
      });
      for (const list of [storage.savedWords, storage.glossHistoryEntries]) {
        const records = list as SavedWord[];
        expect(records).toHaveLength(2);
        const privateWord = records.find((item) => item.word === 'sliver');
        expect(privateWord).toBeDefined();
        for (const key of ['sourceTitle', 'sourceUrl', 'contextSentence'])
          expect(privateWord).not.toHaveProperty(key);
        expect(records.find((item) => item.word === 'crescent')?.sourceTitle).toBe('Evening notes');
      }
    } finally {
      await context.close();
    }
  },
);

test(
  'the second of two equal words keeps its own sentence and the chosen meaning',
  { timeout: 30_000 },
  async () => {
    const context = await extensionContext();
    try {
      context.setDefaultTimeout(6_000);
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      await context.route('https://reader.example/**', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><title>Two bats</title><p style="margin:120px;font-size:24px">She
            watched the bat take <em>flight</em>. He swung the <b id="second">bat</b> and hit the ball.</p>`,
        }),
      );
      await worker.evaluate(() => {
        globalThis.fetch = async () =>
          Response.json([
            {
              word: 'bat',
              meanings: [
                {
                  partOfSpeech: 'noun',
                  definitions: [
                    { definition: 'A flying mammal.' },
                    { definition: 'A club for hitting a ball.' },
                  ],
                },
              ],
            },
          ]);
      });
      const reader = await context.newPage();
      await reader.goto('https://reader.example/bats?session=private');
      await reader.locator('#gloss-extension-host').waitFor({ state: 'attached' });
      await reader.locator('#second').dblclick();
      const press = await tooltip(reader);
      await press('Explain selected text with Gloss');
      await press('Save word', false);
      await press('A club for hitting a ball.', true, 'radio');
      await press('Save word');
      await press('Remove', false);
      const saved = () =>
        worker.evaluate(
          async () =>
            (await chrome.storage.local.get('savedWords')).savedWords as unknown as SavedWord[],
        );
      expect((await saved())[0]).toMatchObject({
        word: 'bat',
        definition: 'A club for hitting a ball.',
        contextSentence: 'He swung the bat and hit the ball.',
        sourceUrl: 'https://reader.example/bats',
      });
      // The right-click save asks the page for the same sentence.
      const [tab] = await worker.evaluate(() =>
        chrome.tabs.query({ url: 'https://reader.example/*' }).catch(() => []),
      );
      const capture = (text = 'bat') =>
        worker.evaluate(
          async ({ id, text }) => {
            const tabs = await chrome.tabs.query({});
            for (const target of id ? [{ id }] : tabs) {
              const found = await chrome.tabs
                .sendMessage(target.id!, { action: 'capture_context', text })
                .catch(() => undefined);
              if (found) return found;
            }
          },
          { id: tab?.id, text },
        );
      expect((await capture()).contextSentence).toBe('He swung the bat and hit the ball.');
      expect((await capture('traversal')).contextSentence).toBeUndefined();
      const select = async (markup: string) => {
        await reader.evaluate((html) => {
          const article = document.createElement('article');
          article.innerHTML = html;
          document.querySelector('article')?.remove();
          document.body.prepend(article);
          const range = document.createRange();
          range.selectNodeContents(article.querySelector('b')!.firstChild!);
          window.getSelection()!.removeAllRanges();
          window.getSelection()!.addRange(range);
        }, markup);
        return (await capture('traversal')).contextSentence;
      };
      const table = '<table><tr><td>CA</td><td>Alphabetically first</td></tr></table>';
      expect(await select(table + '<h3><b>traversal</b></h3>' + table)).toBeUndefined();
      expect(await select(table + 'Graph <b>traversal</b>.' + table)).toBe('Graph traversal.');
      expect(
        await select('<p>Graph <b>traversal</b><span hidden>secret</span> works.<br>Next</p>'),
      ).toBe('Graph traversal works.');
      expect(
        await select(
          '<p>CAAlphabetically firstADDOnly unvisited neighbourDBAlphabetically firstBEAlphabetically firstECBacktrack <b>traversal</b></p>',
        ),
      ).toBeUndefined();
      const long = await select(
        '<p>' + 'before '.repeat(90) + '<b>traversal</b>' + ' after'.repeat(90) + '</p>',
      );
      expect(long).toContain('before traversal after');
      expect(long.length).toBeLessThanOrEqual(220);
    } finally {
      await context.close();
    }
  },
);

// Captions drawn the way YouTube draws them: one block per line, no text track.
const player = `<!doctype html><title>A short talk</title>
<style>video{width:900px;height:500px;background:#222;display:block}
.ytp-caption-window-container{position:absolute;top:400px;left:250px;font-size:30px;color:#fff}
.caption-visual-line{display:block}</style>
<video></video><div class="ytp-caption-window-container"></div>
<script>
const rate = 8000, seconds = 20, size = rate * seconds, wav = new DataView(new ArrayBuffer(44 + size));
const put = (at, text) => [...text].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
put(0, 'RIFF'); wav.setUint32(4, 36 + size, true); put(8, 'WAVEfmt '); wav.setUint32(16, 16, true);
wav.setUint16(20, 1, true); wav.setUint16(22, 1, true); wav.setUint32(24, rate, true);
wav.setUint32(28, rate, true); wav.setUint16(32, 1, true); wav.setUint16(34, 8, true);
put(36, 'data'); wav.setUint32(40, size, true); new Uint8Array(wav.buffer, 44).fill(128);
const video = document.querySelector('video'), box = document.querySelector('div');
video.src = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
const cues = [[1.5, 3.5, ['We had to', 'break the ice.']], [4, 6, ['Nobody could put up with it.']]];
let last;
setInterval(() => {
  const cue = cues.find(([a, b]) => video.currentTime >= a && video.currentTime < b);
  if (cue === last) return;
  last = cue;
  box.innerHTML = (cue ? cue[2] : []).map((t) => '<span class="caption-visual-line"><span class="ytp-caption-segment">' + t + '</span></span>').join('');
}, 30);
window.keys = [];
document.addEventListener('keydown', (e) => keys.push(e.key));
</script>`;

test(
  'a phrase is chosen from a drawn caption, saved with its line, and the line replays',
  { timeout: 45_000 },
  async () => {
    const context = await withCommands();
    try {
      context.setDefaultTimeout(6_000);
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      await context.route('https://www.youtube.com/**', (route) =>
        route.fulfill({ contentType: 'text/html', body: player }),
      );
      await worker.evaluate(() => {
        globalThis.fetch = async (input) => {
          const word = decodeURIComponent(String(input).split('/').at(-1)!);
          if (!['ice', 'break the ice'].includes(word)) throw new Error('Unexpected ' + word);
          const definition = word === 'ice' ? 'Frozen water.' : 'To start talking.';
          return Response.json([
            { word, meanings: [{ partOfSpeech: 'noun', definitions: [{ definition }] }] },
          ]);
        };
      });
      const page = await context.newPage();
      await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=private');
      await page.locator('#gloss-extension-host').waitFor({ state: 'attached' });
      const time = () => page.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime);
      const paused = () => page.locator('video').evaluate((v: HTMLVideoElement) => v.paused);
      // The captions are found and watched within a couple of seconds.
      await page.waitForTimeout(1500);
      await page.locator('video').evaluate((v: HTMLVideoElement) => v.play());
      await expect.poll(time).toBeGreaterThan(2);
      const segment = page.locator('.ytp-caption-segment').nth(1);
      const box = (await segment.boundingBox())!;
      const hit = () => page.mouse.click(box.x + box.width - 18, box.y + box.height / 2);
      const press = await tooltip(page);
      await hit();
      await page.mouse.dblclick(box.x + box.width - 18, box.y + box.height / 2);
      expect(await press.text()).not.toContain('Explain selected text with Gloss');
      await page.evaluate(() => window.getSelection()?.removeAllRanges());
      expect(await paused()).toBe(false);
      expect(await press.text()).not.toContain('Gloss definition');
      await page.keyboard.down('Alt');
      await hit();
      await page.keyboard.up('Alt');
      await press('Save word', false);
      expect(await paused()).toBe(true);
      expect(await press.text()).toContain('Frozen water.');
      // The first word of the phrase joins the one that was looked up.
      await press('break');
      await press('Look up “break the ice”');
      await expect.poll(press.text).toContain('To start talking.');
      await press('Save word');
      await press('Remove', false);
      const saved = await worker.evaluate(
        async () =>
          (await chrome.storage.local.get('savedWords')).savedWords as unknown as SavedWord[],
      );
      expect(saved[0]).toMatchObject({
        word: 'break the ice',
        contextSentence: 'We had to break the ice.',
        sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1s',
      });
      await press('Replay line');
      await expect.poll(time).toBeLessThan(1.6);
      expect(await paused()).toBe(false);
      await expect.poll(paused, { timeout: 5_000 }).toBe(true);
      expect(await time()).toBeGreaterThan(3.3);
      expect(await time()).toBeLessThan(4.3);
      // The player must not react to keys used in the card.
      await page.keyboard.press('ArrowRight');
      expect(await page.evaluate(() => (window as unknown as { keys: string[] }).keys)).toEqual([
        'Alt',
      ]);
      await press('Close');
      await expect.poll(paused).toBe(false);
      // With nothing selected, the shortcut opens the caption for the keyboard.
      await expect.poll(time).toBeGreaterThan(4.4);
      await shortcut(worker);
      await press('Nobody', false);
      expect(await paused()).toBe(true);
      for (const key of ['ArrowRight', 'ArrowRight', 'Enter', 'ArrowRight', 'ArrowRight', 'Enter'])
        await page.keyboard.press(key);
      await press('Look up “put up with”', false);
    } finally {
      await context.close();
    }
  },
);

test(
  'a due word met on a page is recalled once and the page stays where it was',
  { timeout: 30_000 },
  async () => {
    const context = await extensionContext();
    try {
      context.setDefaultTimeout(6_000);
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      await context.route('https://reader.example/**', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><title>Night</title><p style="margin:900px 120px;font-size:24px">A
            <span>crescent</span> moon rose.</p>`,
        }),
      );
      await worker.evaluate(async () => {
        await chrome.storage.local.set({
          savedWords: [
            {
              word: 'crescent',
              definition: 'The meaning I saved.',
              phonetic: null,
              partOfSpeech: 'noun',
              savedAt: Date.now() - 3 * 86_400_000,
            },
          ],
        });
        globalThis.fetch = async () =>
          Response.json([
            {
              word: 'crescent',
              meanings: [
                { partOfSpeech: 'noun', definitions: [{ definition: 'A curved shape.' }] },
              ],
            },
          ]);
      });
      const page = await context.newPage();
      await page.goto('https://reader.example/night');
      await page.locator('#gloss-extension-host').waitFor({ state: 'attached' });
      const word = page.getByText('crescent', { exact: true });
      await word.scrollIntoViewIfNeeded();
      const scroll = await page.evaluate(() => scrollY);
      const press = await tooltip(page);
      const lookUp = async () => {
        await word.dblclick();
        await press('Explain selected text with Gloss');
      };
      const stored = () =>
        worker.evaluate(() =>
          chrome.storage.local.get(['savedWords', 'glossLearningStats', 'glossPracticeVault']),
        );
      await lookUp();
      await press('Show meaning', false);
      const hidden = await press.text();
      expect(hidden).not.toContain('The meaning I saved.');
      expect(hidden).not.toContain('A curved shape.');
      // S saves or removes a word on the ordinary card. It must not remove this one.
      await page.keyboard.press('s');
      await press('Show meaning');
      await press('I knew it', false);
      expect(await press.text()).toContain('The meaning I saved.');
      await press('I knew it');
      await press('Remove', false);
      expect(await press.text()).toMatch(/\+5 XP\. Again in \d+ days?/);
      const after = await stored();
      expect(after.glossLearningStats).toMatchObject({ totalReviews: 1, correctReviews: 1 });
      expect(after.glossPracticeVault).not.toContain('crescent');
      const [item] = after.savedWords as SavedWord[];
      expect(item.srs?.dueAt).toBeGreaterThan(Date.now());
      expect(item.deletedAt).toBeUndefined();
      expect(await page.evaluate(() => scrollY)).toBe(scroll);
      await press('Close');
      // No longer due, so the next lookup is an ordinary one.
      await lookUp();
      await press('Remove', false);
      expect(await press.text()).toContain('A curved shape.');
      expect((await stored()).glossLearningStats).toMatchObject({ totalReviews: 1 });
      // A page script cannot send a review, because only extensions have the channel.
      expect(await page.evaluate(() => typeof globalThis.chrome?.runtime?.sendMessage)).toBe(
        'undefined',
      );
    } finally {
      await context.close();
    }
  },
);

test('native captions only become selectable while holding Alt or using the shortcut', async () => {
  const context = await withCommands();
  try {
    const page = await context.newPage();
    await page.route('https://reader.example/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: player.replace('class="ytp-caption-window-container"', ''),
      }),
    );
    await page.goto('https://reader.example/native');
    const press = await tooltip(page);
    await page.locator('video').evaluate((video: HTMLVideoElement) => {
      const track = video.addTextTrack('captions', 'English', 'en');
      track.mode = 'showing';
      track.addCue(new VTTCue(0, 10, 'A crescent moon.'));
      video.currentTime = 0.5;
    });
    await page.waitForTimeout(1300);
    expect(await press.text()).not.toContain('Look up crescent');
    await page.keyboard.down('Alt');
    await press('Look up crescent', false);
    await page.keyboard.up('Alt');
    await expect.poll(press.text).not.toContain('Look up crescent');
    await page.keyboard.down('Alt');
    await press('Look up crescent', false);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await expect.poll(press.text).not.toContain('Look up crescent');
    await page.keyboard.up('Alt');
    const worker = context.serviceWorkers()[0];
    await shortcut(worker);
    await press('Replay line', false);
    await press('crescent');
    await press('Look up “crescent”', false);
  } finally {
    await context.close();
  }
});

test('one shortcut uses only the focused frame and ignores editable text', async () => {
  const context = await withCommands();
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const page = await context.newPage();
    await worker.evaluate(() => {
      const words: string[] = [];
      Object.assign(globalThis, { words });
      globalThis.fetch = async (input) => {
        const word = String(input).split('/').at(-1)!;
        words.push(word);
        return Response.json([
          {
            word,
            meanings: [{ partOfSpeech: 'noun', definitions: [{ definition: 'An example.' }] }],
          },
        ]);
      };
    });
    const requests = () =>
      worker.evaluate(() => (globalThis as typeof globalThis & { words: string[] }).words);
    await page.route('https://frames.example/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: route.request().url().endsWith('/inner')
          ? '<p><span>focused</span></p>'
          : '<p>stale</p><input value="private"><iframe src="/inner"></iframe>',
      }),
    );
    await page.goto('https://frames.example/index');
    const frame = page.frameLocator('iframe');
    for (const scope of [page, frame])
      await scope.locator('#gloss-extension-host').waitFor({ state: 'attached' });
    await page.locator('p').selectText();
    await page.locator('input').selectText();
    await shortcut(worker);
    await page.waitForTimeout(200);
    expect(await requests()).toEqual([]);
    await page.locator('p').selectText();
    await frame.locator('span').dblclick();
    expect(await frame.locator('span').evaluate(() => getSelection()?.toString())).toBe('focused');
    expect(await page.evaluate(() => getSelection()?.toString())).toBe('stale');
    await shortcut(worker);
    await expect.poll(requests).toEqual(['focused']);
    await page.waitForTimeout(200);
    expect(await requests()).toEqual(['focused']);
  } finally {
    await context.close();
  }
});
