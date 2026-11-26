import { base64ToBytes, bytesToBase64 } from './keys';

export const CIPHER_VERSION = 0x01;
const IV_LENGTH = 12;
const AUTH_TAG_MIN_LENGTH = 16;

/**
 * Encrypts plaintext with AES-256-GCM and packs as:
 * [version(1B) || iv(12B) || ciphertext+authTag] -> Base64 string.
 */
export async function encryptBytes(aesKey: CryptoKey, plaintext: Uint8Array): Promise<string> {
  const iv = new Uint8Array(IV_LENGTH);
  crypto.getRandomValues(iv);

  const plaintextBuf = new Uint8Array(plaintext);
  const encryptedBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    plaintextBuf,
  );

  const encryptedBytes = new Uint8Array(encryptedBuf);
  const packed = new Uint8Array(1 + IV_LENGTH + encryptedBytes.byteLength);
  packed[0] = CIPHER_VERSION;
  packed.set(iv, 1);
  packed.set(encryptedBytes, 1 + IV_LENGTH);

  return bytesToBase64(packed);
}

/**
 * Unpacks Base64 [version(1B) || iv(12B) || ciphertext+authTag] and decrypts with AES-256-GCM.
 */
export async function decryptBytes(aesKey: CryptoKey, base64Payload: string): Promise<Uint8Array> {
  const packed = base64ToBytes(base64Payload);
  if (packed.byteLength < 1 + IV_LENGTH + AUTH_TAG_MIN_LENGTH) {
    throw new Error('Encrypted payload is too short');
  }

  const version = packed[0];
  if (version !== CIPHER_VERSION) {
    throw new Error(`Unsupported cipher version: ${version}`);
  }

  const iv = packed.slice(1, 1 + IV_LENGTH);
  const ciphertext = packed.slice(1 + IV_LENGTH);

  const decryptedBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    ciphertext,
  );

  return new Uint8Array(decryptedBuf);
}
