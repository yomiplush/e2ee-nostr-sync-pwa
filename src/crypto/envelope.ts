import { decode, encode } from 'cbor-x';

export type EnvelopeType = 'yjs-update' | 'yjs-state-vector' | 'clipboard-clip';

export interface SyncEnvelope {
  type: EnvelopeType;
  senderDeviceId: string;
  timestamp: number;
  payload: Uint8Array;
}

const VALID_TYPES: ReadonlySet<string> = new Set<EnvelopeType>([
  'yjs-update',
  'yjs-state-vector',
  'clipboard-clip',
]);

export function encodeEnvelope(envelope: SyncEnvelope): Uint8Array {
  const encoded = encode({
    type: envelope.type,
    senderDeviceId: envelope.senderDeviceId,
    timestamp: envelope.timestamp,
    payload: envelope.payload,
  });
  return new Uint8Array(encoded.buffer, encoded.byteOffset, encoded.byteLength);
}

export function decodeEnvelope(bytes: Uint8Array): SyncEnvelope {
  const raw: unknown = decode(bytes);
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('Invalid CBOR envelope: expected map/object');
  }

  const record = raw as Record<string, unknown>;
  if (typeof record.type !== 'string' || !VALID_TYPES.has(record.type)) {
    throw new Error(`Invalid envelope type: ${String(record.type)}`);
  }
  if (typeof record.senderDeviceId !== 'string' || record.senderDeviceId.length === 0) {
    throw new Error('Invalid senderDeviceId');
  }
  if (typeof record.timestamp !== 'number' || !Number.isFinite(record.timestamp)) {
    throw new Error('Invalid timestamp');
  }
  if (!(record.payload instanceof Uint8Array)) {
    throw new Error('Invalid payload: expected Uint8Array');
  }

  return {
    type: record.type as EnvelopeType,
    senderDeviceId: record.senderDeviceId,
    timestamp: record.timestamp,
    payload: new Uint8Array(record.payload),
  };
}
