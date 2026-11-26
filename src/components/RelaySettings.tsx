import { useState } from 'react';
import type { RelayStatus } from '../sync/nostrRelay';

interface RelaySettingsProps {
  relays: string[];
  relayStatuses: RelayStatus[];
  onChangeRelays: (next: string[]) => void;
  onPanicWipe: () => void;
}

export function RelaySettings({
  relays,
  relayStatuses,
  onChangeRelays,
  onPanicWipe,
}: RelaySettingsProps) {
  const [newRelay, setNewRelay] = useState('');
  const [error, setError] = useState<string | null>(null);

  const statusMap = new Map(relayStatuses.map((s) => [s.url, s.state]));

  const handleAdd = () => {
    const trimmed = newRelay.trim();
    if (!trimmed.startsWith('wss://')) {
      setError('リレーURLは wss:// で始まる必要があります');
      return;
    }
    if (relays.includes(trimmed)) {
      setError('すでに登録されています');
      return;
    }
    setError(null);
    onChangeRelays([...relays, trimmed]);
    setNewRelay('');
  };

  const handleRemove = (url: string) => {
    onChangeRelays(relays.filter((r) => r !== url));
  };

  const handleWipe = () => {
    if (window.confirm('ローカルの秘密鍵・メモ・クリップボードをすべて完全消去します。よろしいですか？')) {
      onPanicWipe();
    }
  };

  return (
    <section className="card">
      <div className="card-header">
        <h2>Nostr リレー設定 & セキュリティ</h2>
      </div>

      <ul className="relay-list">
        {relays.map((url) => {
          const st = statusMap.get(url) ?? 'disconnected';
          return (
            <li key={url} className="relay-item">
              <div className="relay-info">
                <span className={`dot ${st === 'connected' ? 'dot-ok' : st === 'connecting' ? 'dot-mid' : 'dot-warn'}`} />
                <code>{url}</code>
              </div>
              <button type="button" className="btn-ghost" onClick={() => handleRemove(url)}>
                削除
              </button>
            </li>
          );
        })}
      </ul>

      <div className="inline-form">
        <input
          type="url"
          value={newRelay}
          onChange={(e) => setNewRelay(e.target.value)}
          placeholder="wss://relay.example.com"
        />
        <button type="button" className="btn-primary" onClick={handleAdd}>
          追加
        </button>
      </div>
      {error && <p className="error-text">{error}</p>}

      <hr className="divider" />

      <div className="danger-zone">
        <div>
          <h3>Panic Wipe（ローカルデータ完全消去）</h3>
          <p className="hint">ブラウザ内の IndexedDB と秘密鍵を即時消去し、新しい空のルームを生成します。</p>
        </div>
        <button type="button" className="btn-danger" onClick={handleWipe}>
          完全消去
        </button>
      </div>
    </section>
  );
}
