import { base64UrlToBytes, bytesToBase64Url } from '../crypto/keys';

export interface PairingData {
  roomSecret: Uint8Array;
  relays: string[];
}

export function buildPairingHash(data: PairingData): string {
  const payload = JSON.stringify({
    v: 1,
    s: bytesToBase64Url(data.roomSecret),
    r: data.relays,
  });
  const encoded = bytesToBase64Url(new TextEncoder().encode(payload));
  return `#pair=${encoded}`;
}

export function buildPairingUrl(originAndPath: string, data: PairingData): string {
  const cleanBase = originAndPath.split('#')[0];
  return `${cleanBase}${buildPairingHash(data)}`;
}

export function parsePairingInput(input: string): PairingData | null {
  const trimmed = input.trim();
  const hashIdx = trimmed.indexOf('#pair=');
  const token = hashIdx >= 0 ? trimmed.slice(hashIdx + '#pair='.length) : trimmed;
  if (!token) return null;

  try {
    const jsonBytes = base64UrlToBytes(token);
    const parsed = JSON.parse(new TextDecoder().decode(jsonBytes)) as {
      v?: unknown;
      s?: unknown;
      r?: unknown;
    };
    if (parsed.v !== 1 || typeof parsed.s !== 'string') return null;

    const roomSecret = base64UrlToBytes(parsed.s);
    if (roomSecret.byteLength !== 32) return null;

    const relays = Array.isArray(parsed.r)
      ? parsed.r.filter((u): u is string => typeof u === 'string' && u.startsWith('wss://'))
      : [];

    return { roomSecret, relays };
  } catch {
    return null;
  }
}
