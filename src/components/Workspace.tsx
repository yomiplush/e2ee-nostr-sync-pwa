import { useEffect, useRef, useState } from 'react';
import type { SyncDocument } from '../sync/doc';
import type { RelayStatus } from '../sync/nostrRelay';

interface WorkspaceProps {
  syncDoc: SyncDocument;
  deviceId: string;
  relayStatuses: RelayStatus[];
  lastSyncAt: number | null;
  onManualSync: () => void;
}

/**
 * Applies minimal prefix/suffix diff from a textarea edit into a Y.Text
 * so concurrent edits from other devices merge without clobbering the document.
 */
function applyDiffToYText(yText: SyncDocument['noteText'], nextValue: string): void {
  const prevValue = yText.toString();
  if (prevValue === nextValue) return;

  let start = 0;
  const minLen = Math.min(prevValue.length, nextValue.length);
  while (start < minLen && prevValue.charCodeAt(start) === nextValue.charCodeAt(start)) {
    start++;
  }

  let prevEnd = prevValue.length;
  let nextEnd = nextValue.length;
  while (
    prevEnd > start &&
    nextEnd > start &&
    prevValue.charCodeAt(prevEnd - 1) === nextValue.charCodeAt(nextEnd - 1)
  ) {
    prevEnd--;
    nextEnd--;
  }

  yText.doc?.transact(() => {
    const deleteCount = prevEnd - start;
    if (deleteCount > 0) {
      yText.delete(start, deleteCount);
    }
    const inserted = nextValue.slice(start, nextEnd);
    if (inserted.length > 0) {
      yText.insert(start, inserted);
    }
  }, 'local');
}

export function Workspace({
  syncDoc,
  deviceId,
  relayStatuses,
  lastSyncAt,
  onManualSync,
}: WorkspaceProps) {
  const [note, setNote] = useState<string>(() => syncDoc.noteText.toString());
  const [clip, setClip] = useState<string>(() => syncDoc.getClipboard().text);
  const [toast, setToast] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const syncNoteFromY = () => {
      const next = syncDoc.noteText.toString();
      setNote((prev) => (prev === next ? prev : next));
    };
    const syncClipFromY = () => {
      setClip(syncDoc.getClipboard().text);
    };

    syncNoteFromY();
    syncClipFromY();

    syncDoc.noteText.observe(syncNoteFromY);
    syncDoc.clipboardMap.observe(syncClipFromY);
    return () => {
      syncDoc.noteText.unobserve(syncNoteFromY);
      syncDoc.clipboardMap.unobserve(syncClipFromY);
    };
  }, [syncDoc]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2000);
  };

  const handlePasteClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) {
        showToast('クリップボードが空です');
        return;
      }
      syncDoc.setClipboard(text, deviceId);
      showToast('貼り付けて同期しました');
    } catch {
      showToast('クリップボードの読み取り権限がありません');
    }
  };

  const handleCopyClipboard = async () => {
    if (!clip) return;
    try {
      await navigator.clipboard.writeText(clip);
      showToast('コピーしました');
    } catch {
      showToast('コピーに失敗しました');
    }
  };

  const connectedCount = relayStatuses.filter((r) => r.state === 'connected').length;
  const totalCount = relayStatuses.length;

  return (
    <main className="workspace">
      <section className="status-bar" aria-live="polite">
        <div className="status-pill">
          <span className={`dot ${connectedCount > 0 ? 'dot-ok' : 'dot-warn'}`} />
          <span>
            Connected: {connectedCount}/{totalCount} relays
          </span>
        </div>
        <div className="status-meta">
          <span>
            {lastSyncAt ? `最終同期: ${new Date(lastSyncAt).toLocaleTimeString()}` : 'ローカル待機中'}
          </span>
          <button type="button" className="btn-ghost" onClick={onManualSync}>
            今すぐ同期
          </button>
        </div>
      </section>

      <section className="card">
        <div className="card-header">
          <h2>クイッククリップボード</h2>
          <div className="btn-row">
            <button type="button" className="btn-primary" onClick={() => void handlePasteClipboard()}>
              貼り付け＆同期
            </button>
            <button type="button" className="btn-secondary" onClick={() => void handleCopyClipboard()} disabled={!clip}>
              コピー
            </button>
          </div>
        </div>
        <textarea
          className="clip-input"
          rows={3}
          value={clip}
          onChange={(e) => syncDoc.setClipboard(e.target.value, deviceId)}
          placeholder="URLやテキストをここに貼り付けると、ペアリング済み端末へE2E暗号化で即時同期されます..."
        />
      </section>

      <section className="card card-grow">
        <div className="card-header">
          <h2>リアルタイム共同メモ帳 (Markdown / CRDT)</h2>
          <span className="hint">{note.length} 文字</span>
        </div>
        <textarea
          ref={textareaRef}
          className="note-input"
          value={note}
          onChange={(e) => {
            const val = e.target.value;
            setNote(val);
            applyDiffToYText(syncDoc.noteText, val);
          }}
          placeholder="# メモを入力...&#10;&#10;オフラインでも編集でき、オンライン復帰時に Yjs CRDT で自動マージされます。"
        />
      </section>

      {toast && <div className="toast">{toast}</div>}
    </main>
  );
}
