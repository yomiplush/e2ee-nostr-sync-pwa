import * as Y from 'yjs';
import type { SyncEnvelope } from '../crypto/envelope';
import type { DerivedRoomKeys } from '../crypto/keys';
import type { SyncDocument } from './doc';
import {
  createSignedSyncEvent,
  KIND_EPHEMERAL_SYNC,
  KIND_SNAPSHOT_SYNC,
  NostrRelayPool,
  type RelayStatus,
} from './nostrRelay';

export interface SyncEngineCallbacks {
  onRelayStatusChange: (statuses: RelayStatus[]) => void;
  onSyncActivity: (timestampMs: number) => void;
}

export class SyncEngine {
  private readonly syncDoc: SyncDocument;
  private readonly keys: DerivedRoomKeys;
  private readonly deviceId: string;
  private readonly pool: NostrRelayPool;
  private readonly callbacks: SyncEngineCallbacks;
  private snapshotTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;

  constructor(
    syncDoc: SyncDocument,
    keys: DerivedRoomKeys,
    deviceId: string,
    relays: string[],
    callbacks: SyncEngineCallbacks,
  ) {
    this.syncDoc = syncDoc;
    this.keys = keys;
    this.deviceId = deviceId;
    this.callbacks = callbacks;

    this.pool = new NostrRelayPool(
      relays,
      keys,
      (envelope) => this.handleRemoteEnvelope(envelope),
      (statuses) => {
        this.callbacks.onRelayStatusChange(statuses);
      },
    );

    this.syncDoc.doc.on('update', this.handleLocalUpdate);
  }

  updateRelays(relays: string[]): void {
    this.pool.setRelays(relays);
  }

  async publishFullSnapshot(): Promise<void> {
    if (this.destroyed) return;
    const state = Y.encodeStateAsUpdate(this.syncDoc.doc);
    const envelope: SyncEnvelope = {
      type: 'yjs-update',
      senderDeviceId: this.deviceId,
      timestamp: Date.now(),
      payload: state,
    };
    const event = await createSignedSyncEvent(this.keys, envelope, KIND_SNAPSHOT_SYNC);
    const sent = this.pool.publish(event);
    if (sent > 0) {
      this.callbacks.onSyncActivity(Date.now());
    }
  }

  destroy(): void {
    this.destroyed = true;
    if (this.snapshotTimer) {
      clearTimeout(this.snapshotTimer);
      this.snapshotTimer = null;
    }
    this.syncDoc.doc.off('update', this.handleLocalUpdate);
    this.pool.close();
  }

  private readonly handleLocalUpdate = (update: Uint8Array, origin: unknown): void => {
    if (this.destroyed || origin === 'remote') return;

    const envelope: SyncEnvelope = {
      type: 'yjs-update',
      senderDeviceId: this.deviceId,
      timestamp: Date.now(),
      payload: update,
    };

    void createSignedSyncEvent(this.keys, envelope, KIND_EPHEMERAL_SYNC).then((event) => {
      if (this.destroyed) return;
      const sent = this.pool.publish(event);
      if (sent > 0) {
        this.callbacks.onSyncActivity(Date.now());
      }
    });

    this.scheduleSnapshot();
  };

  private scheduleSnapshot(): void {
    if (this.snapshotTimer) clearTimeout(this.snapshotTimer);
    this.snapshotTimer = setTimeout(() => {
      this.snapshotTimer = null;
      void this.publishFullSnapshot();
    }, 1500);
  }

  private handleRemoteEnvelope(envelope: SyncEnvelope): void {
    if (this.destroyed) return;
    if (envelope.senderDeviceId === this.deviceId) return;

    if (envelope.type === 'yjs-update' || envelope.type === 'clipboard-clip') {
      Y.applyUpdate(this.syncDoc.doc, envelope.payload, 'remote');
      this.callbacks.onSyncActivity(Date.now());
    }
  }
}
