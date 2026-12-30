import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  changeVaultPassphrase,
  createInitialSRS,
  DEFAULT_LEARNING_STATS,
  exportEncryptedVault,
  importEncryptedVault,
  updateEncryptedVault,
} from '@gloss/core';

const data = {
  savedWords: [
    {
      word: 'élan',
      partOfSpeech: 'noun',
      definition: 'energy and enthusiasm',
      phonetic: '/eɪˈlɒn/',
      savedAt: 1234,
      tags: ['Books'],
      srs: createInitialSRS(1234),
      contextSentence: 'She played with élan.',
      sourceUrl: 'https://example.com/reading',
      notes: 'उत्साह 📖'.repeat(2000),
    },
  ],
  stats: DEFAULT_LEARNING_STATS,
};
const passphrase = 'private reading journal';
const owner = 'device-1';
const { content, recoveryKey } = await exportEncryptedVault(data, passphrase, owner);

describe('encrypted vault v1', () => {
  it('round-trips Unicode words, notes, context, schedule and stats without exposing them', async () => {
    for (const text of [
      'élan',
      'example.com',
      'उत्साह',
      'savedWords',
      'totalLookups',
      passphrase,
      recoveryKey,
    ]) {
      assert.ok(!content.includes(text));
    }
    assert.deepEqual(await importEncryptedVault(content, { passphrase }, owner), data);
    assert.deepEqual(await importEncryptedVault(content, { recoveryKey }), data);
  });

  it('rejects incorrect credentials, foreign owners and tampered ciphertext or AAD', async () => {
    await assert.rejects(importEncryptedVault(content, { passphrase: 'another passphrase' }));
    await assert.rejects(importEncryptedVault(content, { recoveryKey: 'A'.repeat(43) + '=' }));
    await assert.rejects(importEncryptedVault(content, { passphrase }, 'device-2'));
    const original = JSON.parse(content);
    const corrupted = (value: string) => (value[0] === 'A' ? 'B' : 'A') + value.slice(1);
    for (const patch of [
      { ownerId: 'device-2' },
      { payload: { ...original.payload, ciphertext: corrupted(original.payload.ciphertext) } },
      { payload: { ...original.payload, iv: corrupted(original.payload.iv) } },
      {
        recoveryWrap: {
          ...original.recoveryWrap,
          ciphertext: corrupted(original.recoveryWrap.ciphertext),
        },
      },
    ]) {
      await assert.rejects(
        importEncryptedVault(JSON.stringify({ ...original, ...patch }), { passphrase }),
      );
    }
  });

  it('rejects malformed envelopes, unexpected fields and untrusted KDF settings before key derivation', async () => {
    const original = JSON.parse(content);
    for (const patch of [
      { schemaVersion: 2 },
      { cipher: 'other' },
      { payload: null },
      { notes: 'plaintext' },
      { kdf: { ...original.kdf, iterations: 1 } },
      { kdf: { ...original.kdf, iterations: 999999999 } },
      { kdf: { ...original.kdf, salt: 'bad' } },
    ]) {
      await assert.rejects(
        importEncryptedVault(JSON.stringify({ ...original, ...patch }), { passphrase }),
        /unsupported/,
      );
    }
    await assert.rejects(importEncryptedVault('not JSON', { passphrase }), /unsupported/);
    await assert.rejects(exportEncryptedVault(data, '  '));
    await assert.rejects(
      exportEncryptedVault(
        { savedWords: [{ ...data.savedWords[0], deletedAt: 2345 }] },
        passphrase,
      ),
    );
  });

  it('uses fresh 96-bit nonces for repeated writes with the same DEK and independent salts per vault', async () => {
    const original = JSON.parse(content);
    const other = JSON.parse((await exportEncryptedVault(data, passphrase, owner)).content);
    assert.notEqual(other.kdf.salt, original.kdf.salt);
    assert.equal(atob(original.kdf.salt).length, 16);
    const nonces = new Set<string>();
    for (const slot of [original.passphraseWrap, original.recoveryWrap, original.payload]) {
      assert.equal(atob(slot.iv).length, 12);
      nonces.add(slot.iv);
    }
    let updated = content;
    for (let i = 0; i < 12; i++) {
      updated = await updateEncryptedVault(updated, { recoveryKey }, { savedWords: [] });
      const next = JSON.parse(updated);
      assert.deepEqual(next.passphraseWrap, original.passphraseWrap);
      nonces.add(next.payload.iv);
    }
    assert.equal(nonces.size, 15);
    assert.deepEqual(await importEncryptedVault(updated, { passphrase }), { savedWords: [] });
  });

  it('rotates only the passphrase slot and allows a reset via the original recovery key', async () => {
    const rotated = await changeVaultPassphrase(content, { passphrase }, 'second passphrase');
    const before = JSON.parse(content);
    const after = JSON.parse(rotated);
    assert.deepEqual(after.payload, before.payload);
    assert.deepEqual(after.recoveryWrap, before.recoveryWrap);
    assert.notEqual(after.kdf.salt, before.kdf.salt);
    assert.notEqual(after.passphraseWrap.iv, before.passphraseWrap.iv);
    await assert.rejects(importEncryptedVault(rotated, { passphrase }));
    assert.deepEqual(
      await importEncryptedVault(rotated, { passphrase: 'second passphrase' }),
      data,
    );
    const reset = await changeVaultPassphrase(rotated, { recoveryKey }, 'third passphrase');
    assert.deepEqual(await importEncryptedVault(reset, { passphrase: 'third passphrase' }), data);
  });
});
