import type { SavedWord, weekRecap } from '@gloss/core';
import { bookSize, clothFor } from './books.ts';

// Drawn on this device. The picture shows words and counts, never notes,
// sentences or sources, and it is only saved when the learner asks for it.
export async function drawWeek(
  recap: ReturnType<typeof weekRecap>,
  headline: string,
  facts: [string, string][],
  words: SavedWord[],
) {
  await Promise.all([
    document.fonts.load('800 80px Besley'),
    document.fonts.load('600 30px Atkinson'),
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
  ctx.font = '600 32px Atkinson';
  const date = (day: string) =>
    new Date(day + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
  ctx.fillText('My week in words, from ' + date(recap.days[0].day), 80, 120);
  ctx.font = '800 92px Besley';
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
  let x = 80;
  for (const item of words) {
    const size = bookSize(item);
    const [w, h] = [size.width * 1.5, size.height * 1.75];
    if (x + w > W - 80) break;
    ctx.fillStyle = color(clothFor(item));
    ctx.beginPath();
    ctx.roundRect(x, board - h, w, h, [6, 6, 0, 0]);
    ctx.fill();
    ctx.fillStyle = '#ffffffa8';
    for (const at of [16, h - 24]) ctx.fillRect(x, board - h + at, w, 3);
    ctx.save();
    ctx.translate(x + w / 2, board - h / 2);
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = 'white';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 34px Besley';
    ctx.fillText(item.word, 0, 0, h - 76);
    ctx.restore();
    x += w + 5;
  }
  ctx.fillStyle = color('board');
  ctx.fillRect(0, board, W, 26);
  ctx.fillStyle = ink;
  facts.slice(0, 4).forEach(([label, value], i) => {
    const left = 80 + i * 236;
    ctx.font = '800 54px Besley';
    ctx.fillText(value, left, 1140, 220);
    ctx.font = '600 27px Atkinson';
    ctx.fillText(label, left, 1182, 220);
  });
  ctx.font = '800 36px Besley';
  ctx.fillText('Gloss', 80, 1280);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) =>
      blob ? resolve(blob) : reject(new Error('Could not draw the picture.')),
    ),
  );
}
