// Report a fixed stage name only. No data from the app belongs in the URL.
let stage = 'startup';
async function until(name, predicate) {
  stage = name;
  for (let i = 0; i < 100; i++) {
    const value = await predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw Error(name);
}
const hasText = (text) => document.body.innerText.includes(text);
const find = (selector) => document.querySelector(selector);
async function click(name, selector) {
  const control = await until(name, () =>
    selector
      ? find(selector)
      : [...document.querySelectorAll('button:enabled')].find((el) => el.innerText.trim() === name),
  );
  control.click();
}

async function popup() {
  await browser.storage.local.set({
    savedWords: [
      {
        word: 'crescent',
        definition: 'curved moon',
        partOfSpeech: 'noun',
        savedAt: Date.now(),
        phonetic: null,
        contextSentence: 'A crescent moon rose.',
      },
    ],
  });
  await click('open-studio', 'button[title="Open Gloss Studio"]');
}

async function studio() {
  await until('shared-word', () => hasText('crescent'));
  await click('Start practice');
  await until('highlight', () => find('.word-focus mark')?.textContent === 'crescent');
  await click('Edit word');
  await until('shared-context', () => find('[name=context]')?.value === 'A crescent moon rose.');
  await click('Save changes');
  await until('saved', () => !find('[name=context]'));
  await click('drive', '.cloud-btn');
  await until('signed-out', () => hasText('Sign in with Google'));
  await click('close', 'button[aria-label=Close]');
  await click('home', 'nav a[href="#today"]');
  await click('more', '.lesson-tools summary');
  await click('Start daily session');
  await click('I don’t know');
  await click('Continue');
  await until('context-practice', () => hasText('A _____ moon rose.'));
  await click('exit', 'button[aria-label="Exit practice"]');
  await until('encrypted-history', async () => {
    const { glossLearningStats: stats, glossPracticeVault: vault } =
      await browser.storage.local.get(['glossLearningStats', 'glossPracticeVault']);
    return stats?.totalReviews === 1 && vault && !JSON.stringify(vault).includes('crescent');
  });
  await click('history', 'button[aria-label=History]');
  await until('missed-word', () => hasText('1 of 1 missed'));
  await click('close-history', 'button[aria-label=Close]');
  stage = 'session-storage';
  await browser.storage.session.set({
    glossAuthToken: { accessToken: 'fixture', expiresAt: Date.now() + 3600000 },
    glossAuthState: { status: 'signed_in', user: { id: 'owner-1', email: 'smoke@example.com' } },
  });
  const persisted = await browser.storage.local.get(['glossAuthState', 'glossAuthToken']);
  if (Object.keys(persisted).length) throw Error('Unexpected persistent sign-in');
  await click('drive-setup', '.cloud-btn');
  await click('Set up encrypted sync');
  await until('legacy-warning', () => hasText('unencrypted Drive file'));
  for (const input of document.querySelectorAll('input[type=password]'))
    input.value = 'test extension sync';
  await click('Create recovery key');
  await click('Enable encrypted sync');
  await until('initial-sync', () => hasText('Last synced'));
  const data = await browser.storage.local.get(['testUploads', 'settings', 'savedWords']);
  if (data.testUploads !== 1 || data.savedWords.length !== 2) throw Error('Merge failed');
  await browser.storage.local.set({
    settings: { ...data.settings, autoSync: true },
    savedWords: data.savedWords.map((word) => ({ ...word, notes: 'Diary', updatedAt: Date.now() })),
  });
  await until(
    'automatic-upload',
    async () => (await browser.storage.local.get('testUploads')).testUploads === 2,
  );
  await click('Lock sync');
  await until('locked', () => hasText('Unlock sync'));
  const result = await browser.runtime.sendMessage({ action: 'sync_now' });
  if (result.ok || result.state.errorCode !== 'locked') throw Error('Expected locked');
  location.hash = 'passed';
}
(location.pathname === '/index.html' ? popup() : studio()).catch(() => {
  location.hash = 'failed-' + stage.replace(/[^\w-]/g, '-');
});
