import type { SavedWord, weekRecap } from '@gloss/core';
import { clothFor, flatSize } from './books.ts';

// Drawn on this device. The picture shows words and counts, never notes,
// sentences or sources, and it is only saved when the learner asks for it.
export async function drawWeek(
  recap: ReturnType<typeof weekRecap>,
  headline: string,
  facts: [string, string][],
  words: SavedWord[],
) {
  await Promise.all([
    document.fonts.load('800 80px Figtree'),
    document.fonts.load('600 30px Figtree'),
  ]);
  const canvas = document.createElement('canvas');
  const [W, H] = [1080, 1350];
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const color = (name: string) =>
    getComputedStyle(document.documentElement)
      .getPropertyValue('--' + name)
      .trim();
  const ink = color('ink');
  ctx.fillStyle = color('wall');
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = ink;
  ctx.font = '600 32px Figtree';
  const date = (day: string) =>
    new Date(day + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
  ctx.fillText('My week in words, from ' + date(recap.days[0].day), 80, 120);
  ctx.font = '750 88px Figtree';
  let y = 236;
  let line = '';
  for (const word of headline.split(' ')) {
    if (line && ctx.measureText(line + ' ' + word).width > W - 160) {
      ctx.fillText(line, 80, y);
      y += 100;
      line = word;
    } else line = line ? line + ' ' + word : word;
  }
  ctx.fillText(line, 80, y);

  const board = 1010;
  const thick = 76;
  let top = board;
  // The longest-lasting words carry the pile.
  for (const item of words.slice(0, 6)) {
    top -= thick;
    if (top < y + 40) break;
    const width = 520 + 400 * flatSize(item).part;
    ctx.fillStyle = color(clothFor(item));
    ctx.beginPath();
    ctx.roundRect(80, top + 3, width, thick - 3, 6);
    ctx.fill();
    ctx.fillStyle = '#ffffff80';
    for (const at of [18, 26]) ctx.fillRect(80 + at, top + 3, 2, thick - 3);
    ctx.fillStyle = 'white';
    ctx.font = '700 36px Figtree';
    ctx.fillText(item.word, 128, top + 51, width - 110);
  }
  ctx.fillStyle = color('board');
  ctx.fillRect(0, board, W, 22);
  ctx.fillStyle = ink;
  facts.slice(0, 4).forEach(([label, value], i) => {
    const left = 80 + i * 236;
    ctx.font = '800 54px Figtree';
    ctx.fillText(value, left, 1140, 220);
    ctx.font = '600 27px Figtree';
    ctx.fillText(label, left, 1182, 220);
  });
  ctx.font = '800 36px Figtree';
  ctx.fillText('Gloss', 80, 1280);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) =>
      blob ? resolve(blob) : reject(new Error('Could not draw the picture.')),
    ),
  );
}
