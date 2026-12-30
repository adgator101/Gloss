import { parseImportedWords } from '@gloss/core/exportService';
import { MAX_IMPORT_BYTES } from '@gloss/core/vault';

export async function readImportFile(file: File) {
  if (file.size > MAX_IMPORT_BYTES) throw new Error('Choose a file smaller than 16 MiB.');
  const raw = (await file.text()).trim();
  let encrypted = /\.gloss\.enc\.json$/i.test(file.name);
  if (!encrypted && raw.startsWith('{')) {
    try {
      encrypted = JSON.parse(raw)?.format === 'gloss-vault';
    } catch {
      throw new Error('Invalid JSON format.');
    }
  }
  if (encrypted) return { encrypted: true as const, content: raw };
  const parsed = parseImportedWords(raw);
  if (parsed.error || !parsed.words.length)
    throw new Error(parsed.error || 'No valid words in this file.');
  return { encrypted: false as const, ...parsed };
}

export function downloadFile(filename: string, content: BlobPart, type = 'application/json') {
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([content], { type }));
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
