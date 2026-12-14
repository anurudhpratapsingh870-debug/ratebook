import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decryptVaultNote,
  encryptVaultNote,
  isVaultEncrypted,
  VAULT_PREFIX,
} from './vaultCrypto';

test('encryptVaultNote encrypts sensitive contract clauses client-side and decrypts with matching passphrase', async () => {
  const secret = '2% annual volume rebate above $250k + fuel surcharge cap at $0';
  const passphrase = 'correct-horse-battery-staple';

  const encrypted = await encryptVaultNote(secret, passphrase);
  assert.equal(isVaultEncrypted(encrypted), true);
  assert.equal(encrypted.startsWith(VAULT_PREFIX), true);
  assert.equal(encrypted.includes('rebate'), false);
  assert.equal(encrypted.includes('250k'), false);

  const decrypted = await decryptVaultNote(encrypted, passphrase);
  assert.equal(decrypted, secret);
});

test('decryptVaultNote rejects wrong passphrases and tampered ciphertexts cleanly', async () => {
  const encrypted = await encryptVaultNote('Net-45 payment terms', 'alpha-vault-99');

  await assert.rejects(
    () => decryptVaultNote(encrypted, 'wrong-passphrase-11'),
    /Incorrect vault passphrase/
  );

  // Tamper ciphertext byte
  const parsed = JSON.parse(encrypted.slice(VAULT_PREFIX.length)) as {
    v: number;
    s: string;
    i: string;
    c: string;
  };
  parsed.c = Buffer.from('tampered-payload').toString('base64');
  const tampered = `${VAULT_PREFIX}${JSON.stringify(parsed)}`;

  await assert.rejects(() => decryptVaultNote(tampered, 'alpha-vault-99'));
});

test('encryptVaultNote rejects short passphrases and leaves plaintext passthrough intact on decrypt', async () => {
  await assert.rejects(() => encryptVaultNote('Clause A', '123'), /at least 6 characters/);
  assert.equal(await decryptVaultNote('Plain unencrypted note', 'any-pass'), 'Plain unencrypted note');
  assert.equal(isVaultEncrypted('Plain unencrypted note'), false);
});
