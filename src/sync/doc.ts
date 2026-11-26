import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';

export interface ClipboardState {
  text: string;
  updatedAt: number;
  updatedBy: string;
}

export interface SyncDocument {
  doc: Y.Doc;
  noteText: Y.Text;
  clipboardMap: Y.Map<unknown>;
  persistence: IndexeddbPersistence | null;
  ready: Promise<void>;
  getClipboard: () => ClipboardState;
  setClipboard: (text: string, deviceId: string) => void;
  destroy: () => Promise<void>;
}

export function createSyncDocument(roomId: string, enableIndexedDb = true): SyncDocument {
  const doc = new Y.Doc();
  const noteText = doc.getText('shared-note');
  const clipboardMap = doc.getMap<unknown>('quick-clipboard');

  let persistence: IndexeddbPersistence | null = null;
  let ready = Promise.resolve();

  if (enableIndexedDb && typeof indexedDB !== 'undefined') {
    persistence = new IndexeddbPersistence(`zerosync-doc-${roomId}`, doc);
    ready = persistence.whenSynced.then(() => undefined);
  }

  const getClipboard = (): ClipboardState => {
    const text = clipboardMap.get('text');
    const updatedAt = clipboardMap.get('updatedAt');
    const updatedBy = clipboardMap.get('updatedBy');
    return {
      text: typeof text === 'string' ? text : '',
      updatedAt: typeof updatedAt === 'number' ? updatedAt : 0,
      updatedBy: typeof updatedBy === 'string' ? updatedBy : '',
    };
  };

  const setClipboard = (text: string, deviceId: string): void => {
    doc.transact(() => {
      clipboardMap.set('text', text);
      clipboardMap.set('updatedAt', Date.now());
      clipboardMap.set('updatedBy', deviceId);
    }, 'local');
  };

  const destroy = async (): Promise<void> => {
    if (persistence) {
      await persistence.destroy();
    }
    doc.destroy();
  };

  return {
    doc,
    noteText,
    clipboardMap,
    persistence,
    ready,
    getClipboard,
    setClipboard,
    destroy,
  };
}
