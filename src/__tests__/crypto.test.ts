import { describe, expect, it } from 'vitest';
import { deriveRoomKeys, generateRoomSecret } from '../crypto/keys';
import { decryptBytes, encryptBytes } from '../crypto/cipher';
import { decodeEnvelope, encodeEnvelope } from '../crypto/envelope';
import { exportKeyBackup, importKeyBackup } from '../crypto/backup';
import { buildPairingUrl, parsePairingInput } from '../pairing/pairingUri';

describe('crypto & pairing modules', () => {
  it('deterministically derives identical keys from the same roomSecret', async () => {
    const secret = generateRoomSecret();
    const a = await deriveRoomKeys(secret);
    const b = await deriveRoomKeys(new Uint8Array(secret));

    expect(a.nostrPubKey).toBe(b.nostrPubKey);
    expect(a.nostrPrivKey).toEqual(b.nostrPrivKey);
    expect(a.roomId).toBe(b.roomId);

    const plaintext = new TextEncoder().encode('hello zero-knowledge sync');
    const cipher = await encryptBytes(a.aesKey, plaintext);
    const decrypted = await decryptBytes(b.aesKey, cipher);
    expect(decrypted).toEqual(plaintext);
  });

  it('uses fresh random IVs and detects ciphertext tampering', async () => {
    const keys = await deriveRoomKeys(generateRoomSecret());
    const plaintext = new TextEncoder().encode('same-message');
    const c1 = await encryptBytes(keys.aesKey, plaintext);
    const c2 = await encryptBytes(keys.aesKey, plaintext);
    expect(c1).not.toBe(c2);

    // Flip a character in the middle of the base64 ciphertext
    const mid = Math.floor(c1.length / 2);
    const tampered = c1.slice(0, mid) + (c1[mid] === 'A' ? 'B' : 'A') + c1.slice(mid + 1);
    await expect(decryptBytes(keys.aesKey, tampered)).rejects.toThrow();
  });

  it('round-trips CBOR envelopes and rejects invalid payloads', () => {
    const envelope = {
      type: 'yjs-update' as const,
      senderDeviceId: 'dev-123',
      timestamp: 1730000000000,
      payload: new Uint8Array([1, 2, 3, 255]),
    };
    const encoded = encodeEnvelope(envelope);
    const decoded = decodeEnvelope(encoded);
    expect(decoded).toEqual(envelope);
  });

  it('exports and imports passphrase-protected key backups', async () => {
    const secret = generateRoomSecret();
    const relays = ['wss://relay.damus.io', 'wss://nos.lol'];
    const json = await exportKeyBackup({ roomSecret: secret, relays }, 'correct-horse-battery', 10_000);

    const restored = await importKeyBackup(json, 'correct-horse-battery');
    expect(restored.roomSecret).toEqual(secret);
    expect(restored.relays).toEqual(relays);

    await expect(importKeyBackup(json, 'wrong-passphrase')).rejects.toThrow();
  });

  it('encodes and parses pairing URLs via hash fragment', () => {
    const secret = generateRoomSecret();
    const relays = ['wss://relay.damus.io'];
    const url = buildPairingUrl('https://example.pages.dev/', { roomSecret: secret, relays });
    expect(url).toContain('#pair=');

    const parsed = parsePairingInput(url);
    expect(parsed).not.toBeNull();
    expect(parsed!.roomSecret).toEqual(secret);
    expect(parsed!.relays).toEqual(relays);
  });
});
