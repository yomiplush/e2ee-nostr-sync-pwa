import { getPublicKey } from 'nostr-tools/pure';

const HKDF_SALT = new TextEncoder().encode('zerosync-hkdf-salt-v1');
const INFO_AES_KEY = new TextEncoder().encode('zerosync/v1/aes-256-gcm');
const INFO_NOSTR_PRIVKEY = new TextEncoder().encode('zerosync/v1/nostr-secp256k1');

export interface DerivedRoomKeys {
  roomSecret: Uint8Array;
  aesKey: CryptoKey;
  nostrPrivKey: Uint8Array;
  nostrPubKey: string;
  roomId: string;
}

export function generateRoomSecret(): Uint8Array {
  const secret = new Uint8Array(32);
  crypto.getRandomValues(secret);
  return secret;
}

export async function deriveRoomKeys(roomSecret: Uint8Array): Promise<DerivedRoomKeys> {
  if (roomSecret.byteLength !== 32) {
    throw new Error(`Invalid roomSecret length: expected 32 bytes, got ${roomSecret.byteLength}`);
  }

  const secretCopy = new Uint8Array(roomSecret);
  const baseKey = await crypto.subtle.importKey(
    'raw',
    secretCopy,
    'HKDF',
    false,
    ['deriveKey', 'deriveBits'],
  );

  const aesKey = await crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: HKDF_SALT,
      info: INFO_AES_KEY,
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );

  const nostrPrivBits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: HKDF_SALT,
      info: INFO_NOSTR_PRIVKEY,
    },
    baseKey,
    256,
  );

  const nostrPrivKey = new Uint8Array(nostrPrivBits);
  const nostrPubKey = getPublicKey(nostrPrivKey);

  return {
    roomSecret: secretCopy,
    aesKey,
    nostrPrivKey,
    nostrPubKey,
    roomId: nostrPubKey.slice(0, 16),
  };
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(base64url: string): Uint8Array {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return base64ToBytes(padded + '='.repeat(padLen));
}
