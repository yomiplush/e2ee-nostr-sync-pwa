import { base64ToBytes, bytesToBase64, bytesToBase64Url, base64UrlToBytes } from './keys';

export interface BackupPayload {
  roomSecret: Uint8Array;
  relays: string[];
}

export interface EncryptedBackupFile {
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

const DEFAULT_PBKDF2_ITERATIONS = 600_000;

async function derivePassphraseKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
): Promise<CryptoKey> {
  const passBytes = new TextEncoder().encode(passphrase);
  const baseKey = await crypto.subtle.importKey('raw', passBytes, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: new Uint8Array(salt),
      iterations,
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function exportKeyBackup(
  payload: BackupPayload,
  passphrase: string,
  iterations: number = DEFAULT_PBKDF2_ITERATIONS,
): Promise<string> {
  if (passphrase.length < 8) {
    throw new Error('Passphrase must be at least 8 characters');
  }

  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const key = await derivePassphraseKey(passphrase, salt, iterations);
  const plaintext = new TextEncoder().encode(
    JSON.stringify({
      roomSecret: bytesToBase64Url(payload.roomSecret),
      relays: payload.relays,
    }),
  );

  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  const file: EncryptedBackupFile = {
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };

  return JSON.stringify(file, null, 2);
}

export async function importKeyBackup(
  jsonText: string,
  passphrase: string,
): Promise<BackupPayload> {
  const parsed: unknown = JSON.parse(jsonText);
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('Invalid backup JSON');
  }

  const file = parsed as Partial<EncryptedBackupFile>;
  if (
    file.version !== 1 ||
    file.kdf !== 'PBKDF2-SHA256' ||
    typeof file.iterations !== 'number' ||
    file.iterations < 10_000 ||
    typeof file.salt !== 'string' ||
    typeof file.iv !== 'string' ||
    typeof file.ciphertext !== 'string'
  ) {
    throw new Error('Unsupported or malformed backup file');
  }

  const salt = base64ToBytes(file.salt);
  const iv = base64ToBytes(file.iv);
  const ciphertext = base64ToBytes(file.ciphertext);
  const key = await derivePassphraseKey(passphrase, salt, file.iterations);

  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv) },
    key,
    new Uint8Array(ciphertext),
  );
  const inner = JSON.parse(new TextDecoder().decode(decrypted)) as {
    roomSecret?: unknown;
    relays?: unknown;
  };

  if (typeof inner.roomSecret !== 'string' || !Array.isArray(inner.relays)) {
    throw new Error('Corrupted backup payload');
  }

  const roomSecret = base64UrlToBytes(inner.roomSecret);
  if (roomSecret.byteLength !== 32) {
    throw new Error('Invalid roomSecret in backup');
  }

  const relays = inner.relays.filter((r): r is string => typeof r === 'string' && r.startsWith('wss://'));
  return { roomSecret, relays };
}
