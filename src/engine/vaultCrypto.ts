const PBKDF2_ITERATIONS = 120_000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveAesKey(passcode: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await globalThis.crypto.subtle.importKey('raw', enc.encode(passcode), 'PBKDF2', false, [
    'deriveKey',
  ]);
  const saltCopy = new Uint8Array(salt);
  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltCopy.buffer,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function hashPasscode(passcode: string, saltBase64?: string): Promise<{ hash: string; salt: string }> {
  const salt = saltBase64 ? base64ToBytes(saltBase64) : globalThis.crypto.getRandomValues(new Uint8Array(16));
  const enc = new TextEncoder();
  const data = new Uint8Array(salt.length + enc.encode(passcode).length);
  data.set(salt);
  data.set(enc.encode(passcode), salt.length);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data.buffer);
  return {
    hash: bytesToBase64(new Uint8Array(digest)),
    salt: bytesToBase64(salt),
  };
}

export async function encryptVaultSecret(plaintext: string, passcode: string): Promise<string> {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passcode, salt);
  const encoded = new TextEncoder().encode(plaintext);
  const cipher = await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  return JSON.stringify({
    v: 1,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(cipher)),
  });
}

export async function decryptVaultSecret(payloadJson: string, passcode: string): Promise<string> {
  const parsed = JSON.parse(payloadJson) as { v: number; salt: string; iv: string; ct: string };
  const salt = base64ToBytes(parsed.salt);
  const iv = base64ToBytes(parsed.iv);
  const ct = base64ToBytes(parsed.ct);
  const key = await deriveAesKey(passcode, salt);
  const decrypted = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv) },
    key,
    new Uint8Array(ct),
  );
  return new TextDecoder().decode(decrypted);
}
