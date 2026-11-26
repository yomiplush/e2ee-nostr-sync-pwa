import { finalizeEvent, verifyEvent, type VerifiedEvent } from 'nostr-tools/pure';
import { decryptBytes, encryptBytes } from '../crypto/cipher';
import { decodeEnvelope, encodeEnvelope, type SyncEnvelope } from '../crypto/envelope';
import type { DerivedRoomKeys } from '../crypto/keys';

export const KIND_EPHEMERAL_SYNC = 20078;
export const KIND_SNAPSHOT_SYNC = 30078;
export const SNAPSHOT_D_TAG = 'sync-state';

export type SyncEventKind = typeof KIND_EPHEMERAL_SYNC | typeof KIND_SNAPSHOT_SYNC;

export interface RelayStatus {
  url: string;
  state: 'connecting' | 'connected' | 'disconnected';
}

export async function createSignedSyncEvent(
  keys: DerivedRoomKeys,
  envelope: SyncEnvelope,
  kind: SyncEventKind = KIND_EPHEMERAL_SYNC,
): Promise<VerifiedEvent> {
  const cborBytes = encodeEnvelope(envelope);
  const encryptedContent = await encryptBytes(keys.aesKey, cborBytes);
  const tags: string[][] = kind === KIND_SNAPSHOT_SYNC ? [['d', SNAPSHOT_D_TAG]] : [];

  return finalizeEvent(
    {
      kind,
      created_at: Math.floor(Date.now() / 1000),
      tags,
      content: encryptedContent,
    },
    keys.nostrPrivKey,
  );
}

export async function parseAndVerifySyncEvent(
  event: unknown,
  keys: DerivedRoomKeys,
): Promise<{ eventId: string; kind: number; envelope: SyncEnvelope }> {
  if (typeof event !== 'object' || event === null) {
    throw new Error('Malformed Nostr event');
  }
  const candidate = event as VerifiedEvent;
  if (candidate.pubkey !== keys.nostrPubKey) {
    throw new Error('Event pubkey does not match room pubkey');
  }
  if (candidate.kind !== KIND_EPHEMERAL_SYNC && candidate.kind !== KIND_SNAPSHOT_SYNC) {
    throw new Error(`Unexpected event kind: ${String(candidate.kind)}`);
  }
  if (!verifyEvent(candidate)) {
    throw new Error('Invalid Nostr event signature');
  }

  const decrypted = await decryptBytes(keys.aesKey, candidate.content);
  const envelope = decodeEnvelope(decrypted);
  return {
    eventId: candidate.id,
    kind: candidate.kind,
    envelope,
  };
}

interface RelayConnection {
  url: string;
  ws: WebSocket | null;
  state: 'connecting' | 'connected' | 'disconnected';
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  backoffMs: number;
  closed: boolean;
}

export class NostrRelayPool {
  private readonly connections = new Map<string, RelayConnection>();
  private readonly seenEventIds = new Set<string>();
  private readonly subId = `zs-${Math.random().toString(36).slice(2, 10)}`;
  private readonly keys: DerivedRoomKeys;
  private readonly onEnvelope: (envelope: SyncEnvelope, eventId: string) => void;
  private readonly onStatusChange: (statuses: RelayStatus[]) => void;

  constructor(
    relays: string[],
    keys: DerivedRoomKeys,
    onEnvelope: (envelope: SyncEnvelope, eventId: string) => void,
    onStatusChange: (statuses: RelayStatus[]) => void,
  ) {
    this.keys = keys;
    this.onEnvelope = onEnvelope;
    this.onStatusChange = onStatusChange;
    this.setRelays(relays);
  }

  setRelays(relays: string[]): void {
    const normalized = Array.from(
      new Set(relays.map((r) => r.trim()).filter((r) => r.startsWith('wss://'))),
    );

    for (const [url, conn] of this.connections.entries()) {
      if (!normalized.includes(url)) {
        this.closeConnection(conn);
        this.connections.delete(url);
      }
    }

    for (const url of normalized) {
      if (!this.connections.has(url)) {
        const conn: RelayConnection = {
          url,
          ws: null,
          state: 'disconnected',
          reconnectTimer: null,
          backoffMs: 1000,
          closed: false,
        };
        this.connections.set(url, conn);
        this.connect(conn);
      }
    }

    this.emitStatus();
  }

  publish(event: VerifiedEvent): number {
    const frame = JSON.stringify(['EVENT', event]);
    let sent = 0;
    for (const conn of this.connections.values()) {
      if (conn.ws && conn.ws.readyState === WebSocket.OPEN) {
        try {
          conn.ws.send(frame);
          sent++;
        } catch {
          // ignore individual socket failure
        }
      }
    }
    return sent;
  }

  getStatuses(): RelayStatus[] {
    return Array.from(this.connections.values()).map((c) => ({
      url: c.url,
      state: c.state,
    }));
  }

  close(): void {
    for (const conn of this.connections.values()) {
      this.closeConnection(conn);
    }
    this.connections.clear();
    this.emitStatus();
  }

  private connect(conn: RelayConnection): void {
    if (conn.closed) return;
    conn.state = 'connecting';
    this.emitStatus();

    let ws: WebSocket;
    try {
      ws = new WebSocket(conn.url);
    } catch {
      this.scheduleReconnect(conn);
      return;
    }

    conn.ws = ws;

    ws.onopen = () => {
      if (conn.closed) {
        ws.close();
        return;
      }
      conn.state = 'connected';
      conn.backoffMs = 1000;
      this.emitStatus();

      const req = [
        'REQ',
        this.subId,
        {
          authors: [this.keys.nostrPubKey],
          kinds: [KIND_EPHEMERAL_SYNC, KIND_SNAPSHOT_SYNC],
        },
      ];
      ws.send(JSON.stringify(req));
    };

    ws.onmessage = (msg) => {
      void this.handleMessage(String(msg.data));
    };

    ws.onerror = () => {
      // onclose will trigger reconnect
    };

    ws.onclose = () => {
      conn.ws = null;
      conn.state = 'disconnected';
      this.emitStatus();
      if (!conn.closed) {
        this.scheduleReconnect(conn);
      }
    };
  }

  private async handleMessage(raw: string): Promise<void> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    if (!Array.isArray(parsed) || parsed[0] !== 'EVENT' || parsed.length < 3) {
      return;
    }

    const rawEvent = parsed[2] as { id?: unknown };
    if (typeof rawEvent?.id === 'string') {
      if (this.seenEventIds.has(rawEvent.id)) return;
      this.seenEventIds.add(rawEvent.id);
      if (this.seenEventIds.size > 2000) {
        const first = this.seenEventIds.values().next().value;
        if (first) this.seenEventIds.delete(first);
      }
    }

    try {
      const verified = await parseAndVerifySyncEvent(rawEvent, this.keys);
      this.onEnvelope(verified.envelope, verified.eventId);
    } catch {
      // Drop tampered, malformed, or foreign-key events silently
    }
  }

  private scheduleReconnect(conn: RelayConnection): void {
    if (conn.closed || conn.reconnectTimer) return;
    const delay = conn.backoffMs;
    conn.backoffMs = Math.min(conn.backoffMs * 2, 30_000);
    conn.reconnectTimer = setTimeout(() => {
      conn.reconnectTimer = null;
      this.connect(conn);
    }, delay);
  }

  private closeConnection(conn: RelayConnection): void {
    conn.closed = true;
    if (conn.reconnectTimer) {
      clearTimeout(conn.reconnectTimer);
      conn.reconnectTimer = null;
    }
    if (conn.ws) {
      try {
        conn.ws.close();
      } catch {
        // ignore
      }
      conn.ws = null;
    }
    conn.state = 'disconnected';
  }

  private emitStatus(): void {
    this.onStatusChange(this.getStatuses());
  }
}
