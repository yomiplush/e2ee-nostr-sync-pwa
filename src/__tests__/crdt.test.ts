import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createSyncDocument } from '../sync/doc';

describe('Yjs CRDT offline merge', () => {
  it('merges concurrent offline edits across two devices without conflict', async () => {
    const docA = createSyncDocument('room-test-a', false);
    const docB = createSyncDocument('room-test-b', false);

    // Initial shared state
    docA.noteText.insert(0, 'Hello ');
    Y.applyUpdate(docB.doc, Y.encodeStateAsUpdate(docA.doc), 'remote');

    // Concurrent offline edits
    docA.noteText.insert(docA.noteText.length, 'from Device A. ');
    docB.noteText.insert(docB.noteText.length, 'from Device B.');

    // Reconnect & exchange updates
    const updateA = Y.encodeStateAsUpdate(docA.doc);
    const updateB = Y.encodeStateAsUpdate(docB.doc);
    Y.applyUpdate(docB.doc, updateA, 'remote');
    Y.applyUpdate(docA.doc, updateB, 'remote');

    expect(docA.noteText.toString()).toBe(docB.noteText.toString());
    expect(docA.noteText.toString()).toContain('Hello ');
    expect(docA.noteText.toString()).toContain('from Device A.');
    expect(docA.noteText.toString()).toContain('from Device B.');

    await docA.destroy();
    await docB.destroy();
  });

  it('syncs quick clipboard state via Y.Map', async () => {
    const docA = createSyncDocument('clip-a', false);
    const docB = createSyncDocument('clip-b', false);

    docA.setClipboard('https://example.com/secret', 'device-a');
    Y.applyUpdate(docB.doc, Y.encodeStateAsUpdate(docA.doc), 'remote');

    expect(docB.getClipboard().text).toBe('https://example.com/secret');
    expect(docB.getClipboard().updatedBy).toBe('device-a');

    await docA.destroy();
    await docB.destroy();
  });
});
