export interface DictionaryEntry {
  word: string;
  phoneticUS: string;
  phoneticUK: string;
  partOfSpeech: string;
  source: 'Free Dictionary API' | 'Wiktionary' | 'Datamuse';
  definitions: {
    meaning: string;
    example?: string;
  }[];
  origin: string;
  synonyms: string[];
  antonyms: string[];
}

export const DICTIONARY: Record<string, DictionaryEntry> = {
  opportunity: {
    word: 'opportunity',
    phoneticUS: '/ˌɑː.pɚˈtuː.nə.t̬i/',
    phoneticUK: '/ˌɒp.əˈtʃuː.nə.ti/',
    partOfSpeech: 'noun',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'A time or set of circumstances that makes it possible to do something.',
        example: 'The train ride gave her an opportunity to finish the book.',
      },
      { meaning: 'A chance to make progress or succeed.' },
    ],
    origin: 'From Latin opportunitas.',
    synonyms: ['chance', 'opening', 'possibility'],
    antonyms: [],
  },
  opening: {
    word: 'opening',
    phoneticUS: '/ˈoʊ.pən.ɪŋ/',
    phoneticUK: '/ˈəʊ.pən.ɪŋ/',
    partOfSpeech: 'noun',
    source: 'Free Dictionary API',
    definitions: [
      { meaning: 'An available position or opportunity.', example: 'There was an opening in the choir.' },
    ],
    origin: 'From open.',
    synonyms: ['opportunity', 'possibility', 'chance'],
    antonyms: [],
  },
  possibility: {
    word: 'possibility',
    phoneticUS: '/ˌpɑː.səˈbɪl.ə.t̬i/',
    phoneticUK: '/ˌpɒs.əˈbɪl.ə.ti/',
    partOfSpeech: 'noun',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Something that may happen or be done.',
        example: 'There is a possibility of snow tonight.',
      },
    ],
    origin: 'From Latin possibilitas.',
    synonyms: ['chance', 'opportunity'],
    antonyms: [],
  },
  ephemeral: {
    word: 'ephemeral',
    phoneticUS: '/ɪˈfɛm.ər.əl/',
    phoneticUK: '/ɪˈfɛm.ə.rəl/',
    partOfSpeech: 'adjective',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Lasting for a very short time.',
        example: 'The beauty of the sunset was ephemeral.',
      },
      {
        meaning: 'Of a plant or organism, completing its life cycle within a brief season.',
        example: 'Desert wildflowers are fiercely ephemeral, blooming only after rare winter rain.',
      },
    ],
    origin: 'From Greek ephēmeros (“lasting only a day”), from epi- (“upon”) + hēmera (“day”).',
    synonyms: ['fleeting', 'transient', 'evanescent', 'brief'],
    antonyms: ['enduring', 'permanent'],
  },
  ubiquitous: {
    word: 'ubiquitous',
    phoneticUS: '/juːˈbɪk.wɪ.təs/',
    phoneticUK: '/juːˈbɪk.wɪ.təs/',
    partOfSpeech: 'adjective',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Present, appearing, or found everywhere at once.',
        example: 'Subtitles have become ubiquitous across late-night streaming and quiet morning commutes.',
      },
    ],
    origin: 'From Modern Latin ubiquitas (“everywhereness”), from Latin ubique (“everywhere”).',
    synonyms: ['omnipresent', 'pervasive', 'universal'],
    antonyms: ['rare', 'scarce'],
  },
  serendipity: {
    word: 'serendipity',
    phoneticUS: '/ˌsɛr.ənˈdɪp.ɪ.ti/',
    phoneticUK: '/ˌsɛr.ənˈdɪp.ɪ.ti/',
    partOfSpeech: 'noun',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'The occurrence of finding valuable, pleasant, or unexpected things by chance and sagacity.',
        example: 'Stumbling on a forgotten novel in a station bookstall felt like pure serendipity.',
      },
    ],
    origin: 'Coined in 1754 by Horace Walpole from the Persian fairy tale The Three Princes of Serendip.',
    synonyms: ['fortuity', 'chance', 'providence'],
    antonyms: ['design', 'misfortune'],
  },
  lucid: {
    word: 'lucid',
    phoneticUS: '/ˈluː.sɪd/',
    phoneticUK: '/ˈluː.sɪd/',
    partOfSpeech: 'adjective',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Expressed clearly and effortlessly easy to understand.',
        example: 'A lucid footnote turns a dense chapter into a genuine pleasure.',
      },
      {
        meaning: 'Bright, luminous, or translucent; showing clear, calm perception.',
        example: 'She remained remarkably lucid throughout the midnight debate.',
      },
    ],
    origin: 'From Latin lucidus (“bright, shining, clear”), from lux (“light”).',
    synonyms: ['clear', 'coherent', 'luminous'],
    antonyms: ['opaque', 'obscure'],
  },
  fleeting: {
    word: 'fleeting',
    phoneticUS: '/ˈfliː.tɪŋ/',
    phoneticUK: '/ˈfliː.tɪŋ/',
    partOfSpeech: 'adjective',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Passing swiftly by; lasting only for a brief, unrecoverable moment.',
        example: 'She caught a fleeting glimpse of the lighthouse through the sea mist.',
      },
    ],
    origin: 'From Old English flēotan (“to float, drift, glide swiftly”).',
    synonyms: ['ephemeral', 'transient', 'brief'],
    antonyms: ['enduring', 'permanent'],
  },
  transient: {
    word: 'transient',
    phoneticUS: '/ˈtræn.ʒənt/',
    phoneticUK: '/ˈtræn.zi.ənt/',
    partOfSpeech: 'adjective',
    source: 'Wiktionary',
    definitions: [
      {
        meaning: 'Remaining only for a short time; impermanent or passing through.',
        example: 'The storm left a transient chill across the courtyard.',
      },
    ],
    origin: 'From Latin transiens (“going across, passing”), from trans- + ire (“to go”).',
    synonyms: ['ephemeral', 'fleeting', 'evanescent'],
    antonyms: ['permanent', 'enduring'],
  },
  evanescent: {
    word: 'evanescent',
    phoneticUS: '/ˌɛv.əˈnɛs.ənt/',
    phoneticUK: '/ˌɛv.əˈnɛs.ənt/',
    partOfSpeech: 'adjective',
    source: 'Wiktionary',
    definitions: [
      {
        meaning: 'Soon passing out of sight, memory, or existence; fading away like vapour.',
        example: 'Their laughter hung in the hallway, bright and evanescent.',
      },
    ],
    origin: 'From Latin evanescere (“to vanish, fade away”), from ex- + vanus (“empty”).',
    synonyms: ['ephemeral', 'fleeting', 'transient'],
    antonyms: ['enduring', 'permanent'],
  },
  brief: {
    word: 'brief',
    phoneticUS: '/briːf/',
    phoneticUK: '/briːf/',
    partOfSpeech: 'adjective',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Of short duration; concise in expression.',
        example: 'A brief pause in the film gives every unfamiliar word room to settle.',
      },
    ],
    origin: 'From Latin brevis (“short, small, concise”).',
    synonyms: ['ephemeral', 'fleeting', 'clear'],
    antonyms: ['enduring', 'permanent'],
  },
  enduring: {
    word: 'enduring',
    phoneticUS: '/ɪnˈdjʊr.ɪŋ/',
    phoneticUK: '/ɪnˈdjʊə.rɪŋ/',
    partOfSpeech: 'adjective',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Continuing or long-lasting; standing firm across time.',
        example: 'Words met inside a great scene tend to leave an enduring impression.',
      },
    ],
    origin: 'From Old French endurer, from Latin indurare (“to make hard”).',
    synonyms: ['permanent', 'clear'],
    antonyms: ['ephemeral', 'fleeting', 'transient'],
  },
  permanent: {
    word: 'permanent',
    phoneticUS: '/ˈpɜːr.mə.nənt/',
    phoneticUK: '/ˈpɜː.mə.nənt/',
    partOfSpeech: 'adjective',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Lasting or intended to last indefinitely without fundamental change.',
        example: 'Spaced repetition moves fragile vocabulary into permanent memory.',
      },
    ],
    origin: 'From Latin permanere (“to stay through to the end”).',
    synonyms: ['enduring', 'universal'],
    antonyms: ['ephemeral', 'transient'],
  },
  omnipresent: {
    word: 'omnipresent',
    phoneticUS: '/ˌɑːm.nɪˈprɛz.ənt/',
    phoneticUK: '/ˌɒm.nɪˈprɛz.ənt/',
    partOfSpeech: 'adjective',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Widely or constantly encountered; present in all places at the same time.',
        example: 'Digital captions are now omnipresent from classrooms to cinema halls.',
      },
    ],
    origin: 'From Medieval Latin omnipraesens (“present everywhere”).',
    synonyms: ['ubiquitous', 'pervasive', 'universal'],
    antonyms: ['rare', 'scarce'],
  },
  pervasive: {
    word: 'pervasive',
    phoneticUS: '/pərˈveɪ.sɪv/',
    phoneticUK: '/pəˈveɪ.sɪv/',
    partOfSpeech: 'adjective',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Spreading widely throughout an area, culture, or body of work.',
        example: 'There was a pervasive warmth in the director’s use of evening light.',
      },
    ],
    origin: 'From Latin pervadere (“to spread through, pass through”).',
    synonyms: ['ubiquitous', 'omnipresent'],
    antonyms: ['rare', 'scarce'],
  },
  universal: {
    word: 'universal',
    phoneticUS: '/ˌjuː.nəˈvɜːr.səl/',
    phoneticUK: '/ˌjuː.nɪˈvɜː.səl/',
    partOfSpeech: 'adjective',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Applicable to all cases, people, or places without exception.',
        example: 'Curiosity about language is a universal human habit.',
      },
    ],
    origin: 'From Latin universalis (“belonging to all”).',
    synonyms: ['ubiquitous', 'omnipresent'],
    antonyms: ['rare'],
  },
  rare: {
    word: 'rare',
    phoneticUS: '/rɛər/',
    phoneticUK: '/reə/',
    partOfSpeech: 'adjective',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Not occurring very often; unusually fine or hard to encounter.',
        example: 'A rare idiom buried in a screenplay makes the best flashcard.',
      },
    ],
    origin: 'From Latin rarus (“thin, sparse, uncommon”).',
    synonyms: ['scarce'],
    antonyms: ['ubiquitous', 'omnipresent'],
  },
  scarce: {
    word: 'scarce',
    phoneticUS: '/skɛərs/',
    phoneticUK: '/skeəs/',
    partOfSpeech: 'adjective',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Insufficient for demand; occurring only in small numbers.',
        example: 'Quiet reading hours feel scarce until you reclaim a few minutes each night.',
      },
    ],
    origin: 'From Anglo-Norman escars, from Vulgar Latin excarpere (“to pluck out”).',
    synonyms: ['rare'],
    antonyms: ['ubiquitous', 'pervasive'],
  },
  fortuity: {
    word: 'fortuity',
    phoneticUS: '/fɔːrˈtuː.ɪ.ti/',
    phoneticUK: '/fɔːˈtjuː.ɪ.ti/',
    partOfSpeech: 'noun',
    source: 'Datamuse',
    definitions: [
      {
        meaning: 'A chance occurrence, especially a fortunate and unexpected one.',
        example: 'Their meeting on the night train owed everything to sheer fortuity.',
      },
    ],
    origin: 'From Latin fortuitus (“happening by chance”), from fors (“luck”).',
    synonyms: ['serendipity', 'chance', 'providence'],
    antonyms: ['design', 'misfortune'],
  },
  chance: {
    word: 'chance',
    phoneticUS: '/tʃæns/',
    phoneticUK: '/tʃɑːns/',
    partOfSpeech: 'noun',
    source: 'Free Dictionary API',
    definitions: [
      { meaning: 'An opportunity to do something.', example: 'This is your chance to speak.' },
      {
        meaning: 'The occurrence of events in the absence of any obvious design or intention.',
        example: 'We met the translator purely by chance after the screening.',
      },
    ],
    origin: 'From Old French cheance, from Late Latin cadentia (“a falling, as of dice”).',
    synonyms: ['opportunity', 'serendipity', 'fortuity'],
    antonyms: ['design'],
  },
  providence: {
    word: 'providence',
    phoneticUS: '/ˈprɑː.vɪ.dəns/',
    phoneticUK: '/ˈprɒv.ɪ.dəns/',
    partOfSpeech: 'noun',
    source: 'Wiktionary',
    definitions: [
      {
        meaning: 'Timely, fortunate circumstance or foresighted care.',
        example: 'By some providence, the notebook remained dry in the rain.',
      },
    ],
    origin: 'From Latin providentia (“foresight”), from pro- + videre (“to see”).',
    synonyms: ['serendipity', 'fortuity'],
    antonyms: ['misfortune'],
  },
  design: {
    word: 'design',
    phoneticUS: '/dɪˈzaɪn/',
    phoneticUK: '/dɪˈzaɪn/',
    partOfSpeech: 'noun',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'A deliberate plan, arrangement, or purposeful intention behind something.',
        example: 'Every shadow-isolated margin in Gloss is quiet by design.',
      },
    ],
    origin: 'From Latin designare (“to mark out, appoint, depict”).',
    synonyms: ['clear', 'coherent'],
    antonyms: ['chance', 'serendipity'],
  },
  misfortune: {
    word: 'misfortune',
    phoneticUS: '/ˌmɪsˈfɔːr.tʃən/',
    phoneticUK: '/ˌmɪsˈfɔː.tʃən/',
    partOfSpeech: 'noun',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Bad luck or an unwelcome, adverse event.',
        example: 'Missing the last ferry turned from misfortune into an unexpected story.',
      },
    ],
    origin: 'From mis- (“bad, wrong”) + fortune (Latin fortuna).',
    synonyms: ['rare'],
    antonyms: ['serendipity', 'providence'],
  },
  clear: {
    word: 'clear',
    phoneticUS: '/klɪər/',
    phoneticUK: '/klɪə/',
    partOfSpeech: 'adjective',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Easy to perceive, read, or understand; free of ambiguity.',
        example: 'Hovering any word reveals a clear definition without stealing your place.',
      },
    ],
    origin: 'From Old French cler, from Latin clarus (“bright, luminous, distinct”).',
    synonyms: ['lucid', 'coherent', 'luminous'],
    antonyms: ['opaque', 'obscure'],
  },
  coherent: {
    word: 'coherent',
    phoneticUS: '/koʊˈhɪr.ənt/',
    phoneticUK: '/kəʊˈhɪə.rənt/',
    partOfSpeech: 'adjective',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Logical, consistent, and forming a unified whole.',
        example: 'Her essay wove three languages into a single coherent argument.',
      },
    ],
    origin: 'From Latin cohaerere (“to stick together, hang together”).',
    synonyms: ['lucid', 'clear'],
    antonyms: ['obscure', 'opaque'],
  },
  luminous: {
    word: 'luminous',
    phoneticUS: '/ˈluː.mə.nəs/',
    phoneticUK: '/ˈluː.mɪ.nəs/',
    partOfSpeech: 'adjective',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Full of or shedding steady, soft light; radiantly clear.',
        example: 'A luminous band of apricot sky stretched above the rooftops.',
      },
    ],
    origin: 'From Latin luminosus (“full of light”), from lumen (“light”).',
    synonyms: ['lucid', 'clear'],
    antonyms: ['obscure', 'opaque'],
  },
  opaque: {
    word: 'opaque',
    phoneticUS: '/oʊˈpeɪk/',
    phoneticUK: '/əʊˈpeɪk/',
    partOfSpeech: 'adjective',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Not letting light through; difficult or impossible to understand.',
        example: 'Legal phrasing often feels opaque until you trace a single root word.',
      },
    ],
    origin: 'From Latin opacus (“shady, darkened, obscure”).',
    synonyms: ['obscure'],
    antonyms: ['lucid', 'clear', 'luminous'],
  },
  obscure: {
    word: 'obscure',
    phoneticUS: '/əbˈskjʊr/',
    phoneticUK: '/əbˈskjʊə/',
    partOfSpeech: 'adjective',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Not clearly expressed, little known, or hard to make out in low light.',
        example: 'An obscure nautical term appeared once in the subtitles and vanished.',
      },
    ],
    origin: 'From Latin obscurus (“dark, indistinct, covered over”).',
    synonyms: ['opaque'],
    antonyms: ['lucid', 'clear', 'universal'],
  },
  glow: {
    word: 'glow',
    phoneticUS: '/ɡloʊ/',
    phoneticUK: '/ɡləʊ/',
    partOfSpeech: 'noun',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'A steady, soft radiance of light or warmth.',
        example: 'The ephemeral glow of twilight vanished before anyone spoke.',
      },
    ],
    origin: 'From Old English glōwan (“to shine brightly, be red-hot”).',
    synonyms: ['luminous', 'lucid'],
    antonyms: ['obscure'],
  },
  twilight: {
    word: 'twilight',
    phoneticUS: '/ˈtwaɪ.laɪt/',
    phoneticUK: '/ˈtwaɪ.laɪt/',
    partOfSpeech: 'noun',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'The soft, diffused light from the sky when the sun lies just below the horizon.',
        example: 'They stood on the pier watching twilight dissolve into indigo.',
      },
    ],
    origin: 'From Late Middle English twi- (“two, half”) + light — the “half-light” between day and night.',
    synonyms: ['ephemeral', 'glow'],
    antonyms: ['clear'],
  },
  vanished: {
    word: 'vanish',
    phoneticUS: '/ˈvæn.ɪʃ/',
    phoneticUK: '/ˈvæn.ɪʃ/',
    partOfSpeech: 'verb',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'To disappear suddenly, completely, or without leaving a trace.',
        example: 'Detected base form automatically: “vanished” → “vanish”.',
      },
    ],
    origin: 'From Old French evaniss-, stem of evanir, from Latin evanescere (“to fade away”).',
    synonyms: ['evanescent', 'fleeting', 'transient'],
    antonyms: ['enduring', 'permanent'],
  },
  anyone: {
    word: 'anyone',
    phoneticUS: '/ˈɛn.i.wʌn/',
    phoneticUK: '/ˈɛn.i.wʌn/',
    partOfSpeech: 'pronoun',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'Any person or people at all; no matter which individual.',
        example: 'Before anyone spoke, the room held its breath for a beat.',
      },
    ],
    origin: 'Compound of Old English ǣnig (“any”) + ān (“one”).',
    synonyms: ['universal'],
    antonyms: ['rare'],
  },
  spoke: {
    word: 'speak',
    phoneticUS: '/spiːk/',
    phoneticUK: '/spiːk/',
    partOfSpeech: 'verb',
    source: 'Free Dictionary API',
    definitions: [
      {
        meaning: 'To utter words in order to convey thought, feeling, or story.',
        example: 'Detected base form automatically: “spoke” → “speak”.',
      },
    ],
    origin: 'From Old English sprecan / specan (“to say, utter, converse”).',
    synonyms: ['coherent', 'lucid'],
    antonyms: ['obscure'],
  },
};

export function lookupWord(raw: string): DictionaryEntry | null {
  const cleaned = raw.toLowerCase().replace(/[^a-z]/g, '');
  return DICTIONARY[cleaned] ?? null;
}
