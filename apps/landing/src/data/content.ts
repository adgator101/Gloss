export const repo = 'https://github.com/adgator101/Gloss';

export const providers = {
  'Free Dictionary API': {
    url: 'https://dictionaryapi.dev/',
    role: 'Definitions, examples and audio',
  },
  Wiktionary: {
    url: 'https://en.wiktionary.org/wiki/Wiktionary:Main_Page',
    role: 'Fallback definitions via REST API',
  },
  Datamuse: {
    url: 'https://www.datamuse.com/api/',
    role: 'Word matches and spelling suggestions',
  },
  'Google Drive API': {
    url: 'https://developers.google.com/workspace/drive/api/guides/appdata',
    role: 'Optional sync through a private folder in your Drive',
  },
  'Web Speech API': {
    url: 'https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API',
    role: 'Browser pronunciation when recorded audio is unavailable',
  },
};

export const faq = [
  [
    'Which browsers can I use?',
    'Gloss supports Chrome, Edge, Brave, Opera and Firefox 140 or later on desktop. The current beta is installed manually. Firefox temporary add-ons need to be loaded again after a restart.',
  ],
  [
    'How do I look up a word?',
    'Highlight up to four words and click the Gloss button, or choose Explain from the right-click menu. You can also hold Alt and double-click a word. For a keyboard shortcut, select text and press Ctrl + Shift + E (Command + Shift + E on a Mac).',
  ],
  [
    'What happens when Gloss can’t find a word?',
    'Gloss tries the base form of a word, such as “study” for “studied”. If Free Dictionary API has no match, Gloss checks Wiktionary, then Datamuse for more matches and spelling suggestions.',
  ],
  [
    'Does Gloss work offline?',
    'You can review saved words and revisit cached definitions offline. Gloss keeps up to 150 recent lookups and refreshes successful results after seven days. New lookups need an internet connection.',
  ],
  [
    'Which subtitles can I click?',
    'Gloss works with text captions on YouTube, Netflix, Prime Video, Disney+, Hulu, Apple TV+ and many embedded players, even in fullscreen. It can’t read subtitles drawn on a canvas or burned into the video itself.',
  ],
  [
    'Can I move my words to Anki?',
    'Yes. Export a TSV file from your wordbook and import it into Anki. You can also export or import CSV and JSON files.',
  ],
  [
    'What browser permissions does Gloss need?',
    'Page access lets Gloss show definitions near selected text and read supported captions, including in embedded players. Storage keeps your words and settings. Context menus enable right-click lookup. Chromium uses an offscreen document for audio. Identity is used when you connect Google Drive.',
  ],
];
