// Runs only in the isolated test background page. Never call a real provider.
let revision = 1;
let content = JSON.stringify({
  meta: { deviceId: 'first-device', schemaVersion: 1, strategy: 'lww', lastModifiedAt: 111 },
  savedWords: [
    {
      word: 'sliver',
      phonetic: null,
      partOfSpeech: 'noun',
      definition: 'small piece',
      notes: 'Diary',
      savedAt: 111,
    },
  ],
});

globalThis.fetch = async (url, init) => {
  if (!String(url).startsWith('https://www.googleapis.com/')) throw Error('Unexpected fetch');
  if (String(url).includes('alt=media')) return new Response(content);
  if (String(url).includes('/upload/')) {
    if (init.method !== 'PATCH' || /sliver|crescent|Diary|curved moon/.test(init.body))
      throw Error('Expected ciphertext only');
    const envelope = init.body.split('\r\n').find((part) => part.includes('gloss-sync-vault'));
    if (!envelope || !init.body.includes('glossVault')) throw Error('Missing vault marker');
    content = envelope;
    await browser.storage.local.set({ testUploads: ++revision - 1 });
    return Response.json({ id: 'file', version: String(revision) });
  }
  return Response.json({
    files: [
      {
        id: 'file',
        version: String(revision),
        ...(revision > 1 ? { appProperties: { glossVault: '1' } } : {}),
      },
    ],
  });
};

browser.runtime.onInstalled.addListener(() =>
  browser.tabs.create({ url: browser.runtime.getURL('index.html') }),
);
