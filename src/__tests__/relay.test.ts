import { describe, expect, it } from 'vitest';
import { deriveRoomKeys, generateRoomSecret } from '../crypto/keys';
import {
  createSignedSyncEvent,
  KIND_EPHEMERAL_SYNC,
  KIND_SNAPSHOT_SYNC,
  parseAndVerifySyncEvent,
  SNAPSHOT_D_TAG,
} from '../sync/nostrRelay';

describe('Nostr E2E sync event signing and verification', () => {
  it('signs, encrypts, verifies, and decrypts ephemeral and snapshot events', async () => {
    const keys = await deriveRoomKeys(generateRoomSecret());
    const envelope = {
      type: 'yjs-update' as const,
      senderDeviceId: 'device-1',
      timestamp: Date.now(),
      payload: new Uint8Array([10, 20, 30, 40]),
    };

    const ephemeralEvent = await createSignedSyncEvent(keys, envelope, KIND_EPHEMERAL_SYNC);
    expect(ephemeralEvent.kind).toBe(KIND_EPHEMERAL_SYNC);
    expect(ephemeralEvent.pubkey).toBe(keys.nostrPubKey);

    const parsedEphemeral = await parseAndVerifySyncEvent(ephemeralEvent, keys);
    expect(parsedEphemeral.envelope).toEqual(envelope);

    const snapshotEvent = await createSignedSyncEvent(keys, envelope, KIND_SNAPSHOT_SYNC);
    expect(snapshotEvent.kind).toBe(KIND_SNAPSHOT_SYNC);
    expect(snapshotEvent.tags).toContainEqual(['d', SNAPSHOT_D_TAG]);

    const parsedSnapshot = await parseAndVerifySyncEvent(snapshotEvent, keys);
    expect(parsedSnapshot.envelope).toEqual(envelope);
  });

  it('rejects events signed by a different room or with tampered content', async () => {
    const keysA = await deriveRoomKeys(generateRoomSecret());
    const keysB = await deriveRoomKeys(generateRoomSecret());

    const event = await createSignedSyncEvent(keysA, {
      type: 'clipboard-clip',
      senderDeviceId: 'device-a',
      timestamp: Date.now(),
      payload: new Uint8Array([1, 2, 3]),
    });

    await expect(parseAndVerifySyncEvent(event, keysB)).rejects.toThrow();

    const tampered = { ...event, content: `${event.content}X` };
    await expect(parseAndVerifySyncEvent(tampered, keysA)).rejects.toThrow();
  });
});
