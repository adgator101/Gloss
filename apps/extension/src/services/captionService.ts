import { MAX_PHRASE_WORDS } from '@gloss/core/dictionary';
import {
  extractSubtitleSentence,
  findAllVideos,
  getActiveNativeCue,
  visibleDomSubtitle,
} from './subtitleService.ts';

// A caption as it was when a word was looked up. Start is missing when the
// player never showed where the line begins, and then it cannot be replayed.
export interface Caption {
  video: HTMLVideoElement;
  text: string;
  at: number;
  start?: number;
  end?: number;
  // The bottom line, which shows when a drawn caption has ended.
  tail?: string;
}

/* ─── Choosing a phrase ─── */

export const captionWords = (text: string) =>
  text
    .trim()
    .split(/\s+/)
    .filter((token) => /[\p{L}\p{N}]/u.test(token));

const bare = (token: string) => token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

export type Span = readonly [first: number, last: number];

export const phraseIn = (words: string[], [first, last]: Span) =>
  words
    .slice(first, last + 1)
    .map(bare)
    .join(' ');

// Start from the word that was looked up, unless the line repeats it and the
// right one is a guess.
export function spanOf(words: string[], word: string): Span | undefined {
  const key = word.toLowerCase();
  const found = words.flatMap((token, i) =>
    [bare(token), bare(token).replace(/['’]s$/i, '')].some((t) => t.toLowerCase() === key)
      ? [i]
      : [],
  );
  return found.length === 1 ? [found[0], found[0]] : undefined;
}

// Outside the phrase, a word extends it. Inside, it starts again from there.
export function choose(span: Span | undefined, index: number): Span {
  if (!span || (index >= span[0] && index <= span[1])) return [index, index];
  const next: Span = [Math.min(span[0], index), Math.max(span[1], index)];
  return next[1] - next[0] < MAX_PHRASE_WORDS ? next : [index, index];
}

/* ─── When a line started ─── */

const JUMP = 1.5;
const SETTLE = 0.6;
const continues = (before: string, now: string) => now.startsWith(before);

// YouTube draws captions without exposing their times, so note the playback time
// at which each line appears. Automatic captions grow word by word and scroll up,
// and a grown or moved line keeps the time it began.
export class LineClock {
  visible: { text: string; start?: number }[] = [];
  private known: { text: string; start: number }[] = [];
  private last?: number;
  private jumpedAt?: number;

  update(lines: string[], time: number) {
    if (this.last === undefined || time < this.last || time - this.last > JUMP) {
      this.jumpedAt = time;
      this.visible = [];
    }
    this.last = time;
    // Straight after a seek, a line may already be halfway through.
    const settled = this.jumpedAt === undefined || time - this.jumpedAt > SETTLE;
    this.visible = lines.map((text) => {
      const same = this.visible.find((line) => continues(line.text, text));
      const start = same ? same.start : settled ? time : this.recall(text, time);
      if (start !== undefined) this.remember(text, start);
      return { text, start };
    });
  }

  private recall(text: string, time: number) {
    return this.known.findLast(
      (line) => continues(text, line.text) && line.start <= time + 0.5 && time - line.start < 15,
    )?.start;
  }

  private remember(text: string, start: number) {
    const prior = this.known.find((line) => line.start === start && continues(line.text, text));
    if (prior) prior.text = text;
    else this.known = [...this.known.slice(-39), { text, start }];
  }
}

const isYouTube = () => /(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname);
const clocks = new WeakMap<HTMLVideoElement, LineClock>();

function youTubeLines() {
  const found = document.querySelectorAll('.ytp-caption-window-container .caption-visual-line');
  return [...found]
    .map((line) => (line.textContent ?? '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

// Returns a function that stops watching.
export function watchCaptions(video: HTMLVideoElement): () => void {
  if (!isYouTube()) return () => {};
  const clock = new LineClock();
  clocks.set(video, clock);
  const tick = () => clock.update(youTubeLines(), video.currentTime);
  video.addEventListener('timeupdate', tick);
  return () => {
    video.removeEventListener('timeupdate', tick);
    clocks.delete(video);
  };
}

/* ─── The caption on screen ─── */

export function captionFor(video: HTMLVideoElement | null, sentence?: string): Caption | undefined {
  if (!video) return undefined;
  const at = video.currentTime;
  const clock = clocks.get(video);
  const lines = clock ? youTubeLines() : [];
  if (clock && lines.length) {
    clock.update(lines, at);
    const { start } = clock.visible[0];
    return { video, at, text: lines.join(' '), start, tail: lines.at(-1) };
  }
  return sentence ? { video, at, text: sentence } : undefined;
}

export function currentCaption(): (Caption & { rect: DOMRect }) | undefined {
  const cue = getActiveNativeCue();
  if (cue) {
    const { video, text, start, end, videoRect: rect } = cue;
    return { video, text, start, end, at: video.currentTime, rect };
  }
  const el = visibleDomSubtitle();
  const video = findAllVideos().find((v) => v.clientWidth >= 160);
  const caption = el && video && captionFor(video, extractSubtitleSentence(el));
  return caption && { ...caption, rect: el.getBoundingClientRect() };
}

/* ─── Replay ─── */

const LEAD = 0.5;
const LONGEST = 15;

function finished({ video, start = 0, end, at, tail }: Caption) {
  const now = video.currentTime;
  if (end !== undefined) return now >= end;
  if (now > start + LONGEST) return true;
  const showing = clocks.get(video)?.visible.at(-1);
  return now > at && !(tail && showing && continues(tail, showing.text));
}

// Play the line again. If the video was waiting for the reader, stop it where
// the line ends. Returns a function that ends the replay early.
export function replay(caption: Caption, done: () => void): () => void {
  const { video, start } = caption;
  if (start === undefined) return () => {};
  const waiting = video.paused;
  const stop = () => {
    video.removeEventListener('timeupdate', watch);
    video.removeEventListener('pause', stop);
    done();
  };
  const watch = () => {
    if (!finished(caption)) return;
    stop();
    if (waiting) video.pause();
  };
  // A cue has an exact start. A noted one is up to a quarter second late.
  video.currentTime = Math.max(0, start - (caption.end === undefined ? LEAD : 0.05));
  video.play().then(
    () => {
      video.addEventListener('timeupdate', watch);
      video.addEventListener('pause', stop);
    },
    () => done(),
  );
  return () => {
    stop();
    if (waiting) video.pause();
  };
}
