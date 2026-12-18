import test from 'node:test';
import assert from 'node:assert/strict';
import { encodePayload, decodePayload } from '../public/js/net/codec.js';

test('codec roundtrip small object', async () => {
  const obj = { v: 1, kind: 'offer', type: 'offer', sdp: 'v=0\r\no=- 123 2 IN IP4 127.0.0.1\r\ns=-\r\n' };
  const encoded = await encodePayload(obj);
  assert.ok(encoded.startsWith('m1.'));
  const decoded = await decodePayload(encoded);
  assert.deepEqual(decoded, obj);
});

test('codec roundtrip large-ish SDP-like payload', async () => {
  const sdp = 'v=0\n' + 'a=candidate:123456789 1 udp 2122260223 192.168.1.10 54321 typ host\n'.repeat(20);
  const obj = { v: 1, kind: 'answer', type: 'answer', sdp, pid: 'p_abc123' };
  const encoded = await encodePayload(obj);
  const decoded = await decodePayload(encoded);
  assert.deepEqual(decoded, obj);
});

test('decode rejects empty', async () => {
  await assert.rejects(() => decodePayload(''), /vacio/i);
});
