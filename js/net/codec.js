/**
 * Codec for manual signaling payloads.
 * Encodes SDP + metadata into a compact base64url string (optionally deflate-compressed).
 * Format: "m1." + base64url(payloadBytes)
 * payloadBytes = deflate-raw(JSON) when CompressionStream is available, else UTF-8 JSON.
 */
const PREFIX = 'm1.';

export async function encodePayload(obj) {
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  const compressed = await maybeCompress(bytes);
  return PREFIX + toBase64Url(compressed);
}

export async function decodePayload(text) {
  const raw = (text || '').trim();
  if (!raw) throw new Error('Codigo vacio.');
  const t = raw.startsWith(PREFIX) ? raw.slice(PREFIX.length) : raw;
  const bytes = fromBase64Url(t);
  const jsonBytes = await maybeDecompress(bytes);
  const json = new TextDecoder().decode(jsonBytes);
  return JSON.parse(json);
}

function toBase64Url(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function maybeCompress(bytes) {
  if (typeof CompressionStream === 'undefined') return bytes;
  try {
    const cs = new CompressionStream('deflate-raw');
    const out = await pipeThrough(bytes, cs);
    // only use compression if it actually helps
    return out.length < bytes.length ? out : bytes;
  } catch {
    return bytes;
  }
}

async function maybeDecompress(bytes) {
  // Try decompression first; if it fails, assume plain JSON.
  if (typeof DecompressionStream !== 'undefined') {
    try {
      const ds = new DecompressionStream('deflate-raw');
      const out = await pipeThrough(bytes, ds);
      // sanity check: looks like JSON
      const first = out[0];
      if (first === 0x7b || first === 0x5b) return out;
    } catch {
      // fall through
    }
  }
  // plain UTF-8 JSON
  return bytes;
}

async function pipeThrough(bytes, transform) {
  const stream = new Blob([bytes]).stream().pipeThrough(transform);
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

export function makeControllerUrl(baseUrl, offerPayload) {
  const url = new URL(baseUrl, location.href);
  // keep existing params like nothing; set hash payload
  url.hash = 'o=' + offerPayload;
  return url.toString();
}

export function readOfferFromLocation() {
  const hash = (location.hash || '').replace(/^#/, '');
  const params = new URLSearchParams(hash);
  return params.get('o') || '';
}
