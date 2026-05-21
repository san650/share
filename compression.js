// Compression helpers backed by the platform CompressionStream API.
//
// Browsers support: 'gzip', 'deflate', 'deflate-raw' universally.
// Brotli ('br') compression is available in Chromium ~124+. Safari may only
// support 'br' for decompression. We probe support at runtime.

const streamToBytes = async (readable) => {
  const reader = readable.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out;
};

const bytesToReadable = (bytes) => new ReadableStream({
  start(controller) {
    controller.enqueue(bytes);
    controller.close();
  },
});

const probe = async (format, kind) => {
  const Ctor = kind === 'compress' ? globalThis.CompressionStream : globalThis.DecompressionStream;
  if (!Ctor) return false;
  try {
    // Probe by running an empty stream — throws synchronously on unsupported format.
    const s = new Ctor(format);
    s.writable.close();
    await streamToBytes(s.readable);
    return true;
  } catch {
    return false;
  }
};

const supportCache = new Map();
export const supports = async (format) => {
  const key = `c:${format}`;
  if (!supportCache.has(key)) {
    supportCache.set(key, await probe(format, 'compress'));
  }
  return supportCache.get(key);
};

const through = async (bytes, format, kind) => {
  const Ctor = kind === 'compress' ? CompressionStream : DecompressionStream;
  const transform = new Ctor(format);
  bytesToReadable(bytes).pipeThrough(transform);
  return streamToBytes(transform.readable);
};

export const compress = (bytes, format) => through(bytes, format, 'compress');
export const decompress = (bytes, format) => through(bytes, format, 'decompress');

// Base64 helpers (binary-safe, no btoa stringification).
export const bytesToBase64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
};

export const base64ToBytes = (b64) => {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
};

export const utf8Encode = (str) => new TextEncoder().encode(str);
export const utf8Decode = (bytes) => new TextDecoder().decode(bytes);
