import { useEffect, useRef, useState } from 'react';
import { deriveRoomKeys, generateRoomSecret, type DerivedRoomKeys } from './crypto/keys';
import { parsePairingInput, type PairingData } from './pairing/pairingUri';
import {
  getOrCreateDeviceId,
  loadOrCreateRoomSecret,
  loadRelays,
  panicWipe,
  saveRelays,
  saveRoomSecret,
} from './storage/localStore';
import { createSyncDocument, type SyncDocument } from './sync/doc';
import type { RelayStatus } from './sync/nostrRelay';
import { SyncEngine } from './sync/syncEngine';
import { Workspace } from './components/Workspace';
import { PairingModal } from './components/PairingModal';
import { RelaySettings } from './components/RelaySettings';

type Tab = 'workspace' | 'pair';

export function App() {
  const [tab, setTab] = useState<Tab>('workspace');
  const [deviceId] = useState<string>(() => getOrCreateDeviceId());
  const [roomSecret, setRoomSecret] = useState<Uint8Array>(() => {
    const fromHash = parsePairingInput(window.location.hash);
    if (fromHash) {
      saveRoomSecret(fromHash.roomSecret);
      if (fromHash.relays.length > 0) saveRelays(fromHash.relays);
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      return fromHash.roomSecret;
    }
    return loadOrCreateRoomSecret();
  });
  const [relays, setRelays] = useState<string[]>(() => loadRelays());
  const [keys, setKeys] = useState<DerivedRoomKeys | null>(null);
  const [syncDoc, setSyncDoc] = useState<SyncDocument | null>(null);
  const [relayStatuses, setRelayStatuses] = useState<RelayStatus[]>([]);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const engineRef = useRef<SyncEngine | null>(null);

  useEffect(() => {
    let cancelled = false;
    let currentDoc: SyncDocument | null = null;
    let currentEngine: SyncEngine | null = null;

    void deriveRoomKeys(roomSecret).then(async (derived) => {
      if (cancelled) return;
      const doc = createSyncDocument(derived.roomId, true);
      currentDoc = doc;
      await doc.ready;
      if (cancelled) {
        await doc.destroy();
        return;
      }

      const engine = new SyncEngine(doc, derived, deviceId, relays, {
        onRelayStatusChange: setRelayStatuses,
        onSyncActivity: setLastSyncAt,
      });
      currentEngine = engine;
      engineRef.current = engine;
      setKeys(derived);
      setSyncDoc(doc);
    });

    return () => {
      cancelled = true;
      engineRef.current = null;
      currentEngine?.destroy();
      if (currentDoc) {
        void currentDoc.destroy();
      }
    };
  }, [roomSecret, deviceId]);

  const handleChangeRelays = (next: string[]) => {
    setRelays(next);
    saveRelays(next);
    engineRef.current?.updateRelays(next);
  };

  const handleJoinRoom = (data: PairingData) => {
    saveRoomSecret(data.roomSecret);
    if (data.relays.length > 0) {
      saveRelays(data.relays);
      setRelays(data.relays);
    }
    setRoomSecret(new Uint8Array(data.roomSecret));
    setTab('workspace');
  };

  const handlePanicWipe = () => {
    const currentRoomId = keys?.roomId;
    engineRef.current?.destroy();
    void panicWipe(currentRoomId).then(() => {
      const fresh = generateRoomSecret();
      saveRoomSecret(fresh);
      setRoomSecret(fresh);
      setRelays(loadRelays());
      setLastSyncAt(null);
      setTab('workspace');
    });
  };

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand">
          <strong>ZeroSync</strong>
          <span className="badge">E2E / Nostr + CRDT</span>
        </div>
        <nav className="nav-tabs">
          <button
            type="button"
            className={tab === 'workspace' ? 'tab active' : 'tab'}
            onClick={() => setTab('workspace')}
          >
            ワークスペース
          </button>
          <button
            type="button"
            className={tab === 'pair' ? 'tab active' : 'tab'}
            onClick={() => setTab('pair')}
          >
            ペアリング & 設定
          </button>
        </nav>
      </header>

      {!syncDoc || !keys ? (
        <div className="loading">暗号鍵とローカルDBを初期化中...</div>
      ) : tab === 'workspace' ? (
        <Workspace
          syncDoc={syncDoc}
          deviceId={deviceId}
          relayStatuses={relayStatuses}
          lastSyncAt={lastSyncAt}
          onManualSync={() => void engineRef.current?.publishFullSnapshot()}
        />
      ) : (
        <div className="settings-stack">
          <PairingModal
            roomSecret={roomSecret}
            relays={relays}
            roomId={keys.roomId}
            onJoinRoom={handleJoinRoom}
          />
          <RelaySettings
            relays={relays}
            relayStatuses={relayStatuses}
            onChangeRelays={handleChangeRelays}
            onPanicWipe={handlePanicWipe}
          />
        </div>
      )}
    </div>
  );
}
