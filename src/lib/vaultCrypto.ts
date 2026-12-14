export const VAULT_PREFIX = 'rbvault:v1:';
const PBKDF2_ITERATIONS = 150_000;

interface VaultEnvelope {
  v: 1;
  s: string; // base64 salt (16 bytes)
  i: string; // base64 IV (12 bytes)
  c: string; // base64 AES-GCM ciphertext
}

function getSubtle(): SubtleCrypto {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle) {
    throw new Error('Web Crypto AES-GCM is unavailable in this environment.');
  }
  return cryptoApi.subtle;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const subtle = getSubtle();
  const rawKey = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    rawKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function isVaultEncrypted(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(VAULT_PREFIX);
}

export async function encryptVaultNote(plaintext: string, passphrase: string): Promise<string> {
  const trimmedPass = passphrase.trim();
  if (trimmedPass.length < 6) {
    throw new Error('Passphrase must be at least 6 characters.');
  }
  const cleanPlain = plaintext.trim();
  if (!cleanPlain) {
    return '';
  }
  if (isVaultEncrypted(cleanPlain)) {
    return cleanPlain;
  }

  const subtle = getSubtle();
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(trimmedPass, salt);
  const encoded = new TextEncoder().encode(cleanPlain);
  const cipherBuffer = await subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, key, encoded);

  const envelope: VaultEnvelope = {
    v: 1,
    s: bytesToBase64(salt),
    i: bytesToBase64(iv),
    c: bytesToBase64(new Uint8Array(cipherBuffer)),
  };

  return `${VAULT_PREFIX}${JSON.stringify(envelope)}`;
}

export async function decryptVaultNote(ciphertext: string, passphrase: string): Promise<string> {
  if (!isVaultEncrypted(ciphertext)) {
    return ciphertext;
  }
  const trimmedPass = passphrase.trim();
  if (trimmedPass.length < 6) {
    throw new Error('Enter your workspace vault passphrase (6+ characters).');
  }

  let parsed: VaultEnvelope;
  try {
    const rawJson = ciphertext.slice(VAULT_PREFIX.length);
    parsed = JSON.parse(rawJson) as VaultEnvelope;
    if (parsed.v !== 1 || !parsed.s || !parsed.i || !parsed.c) {
      throw new Error('Malformed vault envelope');
    }
  } catch {
    throw new Error('Encrypted contract note format could not be parsed.');
  }

  try {
    const subtle = getSubtle();
    const salt = base64ToBytes(parsed.s);
    const iv = base64ToBytes(parsed.i);
    const cipherBytes = base64ToBytes(parsed.c);
    const key = await deriveAesKey(trimmedPass, salt);
    const plainBuffer = await subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(cipherBytes)
    );
    return new TextDecoder().decode(plainBuffer);
  } catch {
    throw new Error('Incorrect vault passphrase or corrupted ciphertext.');
  }
}
