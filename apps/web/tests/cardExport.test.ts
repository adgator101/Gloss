import assert from 'node:assert/strict';
import { it } from 'node:test';
import { toFile } from '../src/usePng.ts';
import { fileName } from '../src/friends/poster.ts';

const name = fileName({ period: 'month', through: '2026-12-31', recalled: 1, reviews: 1, xp: 10 });
function canvas(toBlob: HTMLCanvasElement['toBlob'], toDataURL?: HTMLCanvasElement['toDataURL']) {
  return { toBlob, toDataURL } as HTMLCanvasElement;
}
it('encodes the selected period once and skips the fallback when a PNG is ready', async () => {
  let reads = 0;
  const image = canvas(
    (done) => done(new Blob(['encoded'])),
    () => {
      reads++;
      return '';
    },
  );
  const file = await toFile(image, name, new AbortController().signal);
  assert.equal(file.name, 'gloss-month-2026-12-31.png');
  assert.equal(file.type, 'image/png');
  assert.equal(await file.text(), 'encoded');
  assert.equal(reads, 0);
});
it('falls back on a stalled encoder and ignores the eventual callback', async () => {
  let late: BlobCallback | undefined;
  const image = canvas(
    (done) => {
      late = done;
    },
    () => 'data:image/png;base64,' + btoa('fallback'),
  );
  const file = await toFile(image, name, new AbortController().signal);
  late?.(new Blob(['stale']));
  assert.equal(await file.text(), 'fallback');
});
it('cancelling a previous card does not read its replacement', async () => {
  const controller = new AbortController();
  let reads = 0;
  const image = canvas(
    () => {},
    () => {
      reads++;
      return '';
    },
  );
  const file = toFile(image, name, controller.signal);
  controller.abort();
  await assert.rejects(file, { name: 'AbortError' });
  assert.equal(reads, 0);
});
