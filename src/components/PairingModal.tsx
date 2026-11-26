import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { exportKeyBackup, importKeyBackup } from '../crypto/backup';
import { buildPairingUrl, parsePairingInput, type PairingData } from '../pairing/pairingUri';

interface PairingModalProps {
  roomSecret: Uint8Array;
  relays: string[];
  roomId: string;
  onJoinRoom: (data: PairingData) => void;
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (options?: { formats?: string[] }) => BarcodeDetectorLike;
  }
}

export function PairingModal({ roomSecret, relays, roomId, onJoinRoom }: PairingModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [manualInput, setManualInput] = useState<string>('');
  const [scanning, setScanning] = useState<boolean>(false);
  const [passphrase, setPassphrase] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const pairingUrl = buildPairingUrl(`${window.location.origin}${window.location.pathname}`, {
    roomSecret,
    relays,
  });

  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(pairingUrl, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 240,
      color: { dark: '#0f172a', light: '#ffffff' },
    }).then((url) => {
      if (active) setQrDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, [pairingUrl]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setScanning(false);
  };

  const startCameraScan = async () => {
    if (!window.BarcodeDetector) {
      setStatusMsg('このブラウザは BarcodeDetector API 非対応です。ペアリングURLを下の入力欄に貼り付けてください。');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setScanning(true);
      setStatusMsg('カメラでQRコードを読み取ってください...');

      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });

      const scanLoop = async () => {
        if (!streamRef.current || !videoRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          for (const code of codes) {
            if (code.rawValue) {
              const parsed = parsePairingInput(code.rawValue);
              if (parsed) {
                stopCamera();
                onJoinRoom(parsed);
                setStatusMsg('QRコードからルームに参加しました！');
                return;
              }
            }
          }
        } catch {
          // ignore transient frame error
        }
        if (streamRef.current) {
          setTimeout(() => void scanLoop(), 250);
        }
      };
      setTimeout(() => void scanLoop(), 400);
    } catch {
      setStatusMsg('カメラの起動に失敗しました。権限を確認してください。');
    }
  };

  const handleManualJoin = () => {
    const parsed = parsePairingInput(manualInput);
    if (!parsed) {
      setStatusMsg('無効なペアリングURLまたはトークンです。');
      return;
    }
    onJoinRoom(parsed);
    setManualInput('');
    setStatusMsg('ルームに参加しました！');
  };

  const handleExportBackup = async () => {
    try {
      const json = await exportKeyBackup({ roomSecret, relays }, passphrase);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `zerosync-backup-${roomId}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg('暗号化バックアップJSONを保存しました。');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'エクスポートに失敗しました');
    }
  };

  const handleImportBackup = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      const restored = await importKeyBackup(text, passphrase);
      onJoinRoom(restored);
      setStatusMsg('バックアップから鍵セットを復元しました！');
    } catch {
      setStatusMsg('復元に失敗しました（パスフレーズまたはファイルを確認してください）。');
    }
  };

  return (
    <section className="card">
      <div className="card-header">
        <h2>QR ペアリング & 鍵バックアップ</h2>
        <span className="hint">Room ID: {roomId}</span>
      </div>

      <div className="pairing-grid">
        <div className="qr-box">
          {qrDataUrl && <img src={qrDataUrl} alt="Pairing QR Code" className="qr-image" />}
          <p className="hint">
            秘密鍵は URL フラグメント（<code>#pair=...</code>）のみに含まれ、サーバーには送信されません。
          </p>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              void navigator.clipboard.writeText(pairingUrl);
              setStatusMsg('ペアリングURLをコピーしました');
            }}
          >
            ペアリングURLをコピー
          </button>
        </div>

        <div className="pairing-actions">
          <h3>別端末のルームに参加</h3>
          <div className="btn-row">
            {!scanning ? (
              <button type="button" className="btn-primary" onClick={() => void startCameraScan()}>
                カメラでQRスキャン
              </button>
            ) : (
              <button type="button" className="btn-danger" onClick={stopCamera}>
                スキャン停止
              </button>
            )}
          </div>
          {scanning && <video ref={videoRef} className="qr-video" muted playsInline />}

          <div className="inline-form">
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="ペアリングURL (#pair=...) を貼り付け"
            />
            <button type="button" className="btn-secondary" onClick={handleManualJoin}>
              参加
            </button>
          </div>

          <hr className="divider" />

          <h3>パスフレーズ保護バックアップ (PBKDF2 + AES-GCM)</h3>
          <input
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder="8文字以上のパスフレーズ"
          />
          <div className="btn-row">
            <button type="button" className="btn-secondary" onClick={() => void handleExportBackup()}>
              JSON エクスポート
            </button>
            <label className="btn-secondary file-label">
              JSON インポート
              <input
                type="file"
                accept="application/json"
                hidden
                onChange={(e) => void handleImportBackup(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>
        </div>
      </div>

      {statusMsg && <p className="status-notice">{statusMsg}</p>}
    </section>
  );
}
