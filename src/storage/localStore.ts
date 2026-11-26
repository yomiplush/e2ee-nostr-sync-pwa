import { base64UrlToBytes, bytesToBase64Url, generateRoomSecret } from '../crypto/keys';

export const DEFAULT_RELAYS: readonly string[] = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.nostr.band',
  'wss://relay.primal.net',
];

const KEY_ROOM_SECRET = 'zerosync.roomSecret.v1';
const KEY_RELAYS = 'zerosync.relays.v1';
const KEY_DEVICE_ID = 'zerosync.deviceId.v1';

export function getOrCreateDeviceId(): string {
  const existing = localStorage.getItem(KEY_DEVICE_ID);
  if (existing) return existing;
  const created = crypto.randomUUID();
  localStorage.setItem(KEY_DEVICE_ID, created);
  return created;
}

export function loadOrCreateRoomSecret(): Uint8Array {
  const stored = localStorage.getItem(KEY_ROOM_SECRET);
  if (stored) {
    try {
      const bytes = base64UrlToBytes(stored);
      if (bytes.byteLength === 32) return bytes;
    } catch {
      // fall through to regenerate
    }
  }
  const secret = generateRoomSecret();
  saveRoomSecret(secret);
  return secret;
}

export function saveRoomSecret(secret: Uint8Array): void {
  localStorage.setItem(KEY_ROOM_SECRET, bytesToBase64Url(secret));
}

export function loadRelays(): string[] {
  const raw = localStorage.getItem(KEY_RELAYS);
  if (!raw) return [...DEFAULT_RELAYS];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const valid = parsed.filter((r): r is string => typeof r === 'string' && r.startsWith('wss://'));
      if (valid.length > 0) return valid;
    }
  } catch {
    // ignore
  }
  return [...DEFAULT_RELAYS];
}

export function saveRelays(relays: string[]): void {
  const unique = Array.from(new Set(relays.map((r) => r.trim()).filter((r) => r.startsWith('wss://'))));
  localStorage.setItem(KEY_RELAYS, JSON.stringify(unique));
}

export async function panicWipe(roomId?: string): Promise<void> {
  localStorage.removeItem(KEY_ROOM_SECRET);
  localStorage.removeItem(KEY_RELAYS);
  localStorage.removeItem(KEY_DEVICE_ID);

  if (typeof indexedDB !== 'undefined') {
    if (roomId) {
      await deleteIdb(`zerosync-doc-${roomId}`);
    }
    if ('databases' in indexedDB) {
      try {
        const dbs = await indexedDB.databases();
        await Promise.all(
          dbs
            .map((d) => d.name)
            .filter((name): name is string => typeof name === 'string' && name.startsWith('zerosync-'))
            .map((name) => deleteIdb(name)),
        );
      } catch {
        // Firefox/Safari fallback already handled above
      }
    }
  }
}

function deleteIdb(name: string): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}
