import { store } from './store.js';
import { makeCommand } from './commands.js';
import { SNIPPET_FIELDS, DUMMY_SNIPPET } from './schema.js';
import { encodeSnippet, decodeSnippet } from './protobuf.js';
import {
  compress, decompress, supports,
  bytesToBase64, base64ToBytes,
  utf8Encode, utf8Decode,
} from './compression.js';
import { generateMatrix, drawToCanvas } from './qr.js';
import { QRScanner } from './scanner.js';

const root = document.getElementById('view');

let view = 'send'; // 'send' | 'receive'
let encodings = []; // [{ id, label, sub, rawSize, qrSize, qrPayload, error? }]

let scanner = null;
let scanStatus = '';
let scanError = '';
let received = null; // { format, snippet, raw }

const fmtBytes = (n) => `${n.toLocaleString()} B`;

// Tiny DOM builder. All text passes through textContent — no parsed HTML, so
// untrusted strings can never become markup.
const el = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (k === 'data') for (const [dk, dv] of Object.entries(v)) node.dataset[dk] = dv;
    else if (k === 'aria') for (const [ak, av] of Object.entries(v)) node.setAttribute(`aria-${ak}`, av);
    else if (k === 'props') Object.assign(node, v);
    else node.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
};

const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild); };

const buildSnippet = (doc) => ({
  title: doc.title || '',
  author: doc.author || '',
  tags: Array.isArray(doc.tags) ? doc.tags : [],
  createdAt: doc.createdAt || new Date().toISOString(),
  content: doc.content || '',
  version: (doc.version | 0) || 1,
});

// ------------------- encoding recipes ---------------------

const encodingRecipes = (snippet) => {
  const jsonBytes = utf8Encode(JSON.stringify(snippet));
  const pbBytes = encodeSnippet(snippet);
  const b64Bytes = (bytes) => utf8Encode(bytesToBase64(bytes));
  return [
    { id: 'json-raw', label: 'JSON · raw', sub: 'UTF-8, no compression',
      build: async () => ({ rawBytes: jsonBytes, qrBytes: jsonBytes }) },
    { id: 'json-gzip', label: 'JSON · gzip', sub: 'gzip(JSON), base64',
      build: async () => {
        const z = await compress(jsonBytes, 'gzip');
        return { rawBytes: z, qrBytes: b64Bytes(z) };
      } },
    { id: 'json-deflate-raw', label: 'JSON · deflate-raw', sub: 'deflate-raw(JSON), base64',
      build: async () => {
        const z = await compress(jsonBytes, 'deflate-raw');
        return { rawBytes: z, qrBytes: b64Bytes(z) };
      } },
    { id: 'json-brotli', label: 'JSON · brotli', sub: 'br(JSON), base64',
      build: async () => {
        if (!(await supports('br'))) throw new Error('Brotli compression not supported in this browser');
        const z = await compress(jsonBytes, 'br');
        return { rawBytes: z, qrBytes: b64Bytes(z) };
      } },
    { id: 'pb-raw', label: 'Protobuf · raw', sub: 'Protobuf, base64',
      build: async () => ({ rawBytes: pbBytes, qrBytes: b64Bytes(pbBytes) }) },
    { id: 'pb-gzip', label: 'Protobuf · gzip', sub: 'gzip(Protobuf), base64',
      build: async () => {
        const z = await compress(pbBytes, 'gzip');
        return { rawBytes: z, qrBytes: b64Bytes(z) };
      } },
    { id: 'pb-brotli', label: 'Protobuf · brotli', sub: 'br(Protobuf), base64',
      build: async () => {
        if (!(await supports('br'))) throw new Error('Brotli compression not supported in this browser');
        const z = await compress(pbBytes, 'br');
        return { rawBytes: z, qrBytes: b64Bytes(z) };
      } },
  ];
};

const recomputeEncodings = async () => {
  const snippet = buildSnippet(store.state.doc);
  const recipes = encodingRecipes(snippet);
  encodings = await Promise.all(recipes.map(async (r) => {
    try {
      const { rawBytes, qrBytes } = await r.build();
      return {
        id: r.id, label: r.label, sub: r.sub,
        rawSize: rawBytes.byteLength,
        qrSize: qrBytes.byteLength,
        qrBytes,
      };
    } catch (err) {
      return { id: r.id, label: r.label, sub: r.sub, error: err.message };
    }
  }));
  render();
};

const decodeAttempts = async (payload) => {
  const attempts = [];
  const tryDecode = async (label, fn) => {
    try {
      const snippet = await fn();
      attempts.push({ label, ok: true, snippet });
      return true;
    } catch (err) {
      attempts.push({ label, ok: false, error: err.message });
      return false;
    }
  };
  if (await tryDecode('JSON · raw', async () => {
    const obj = JSON.parse(payload);
    if (typeof obj !== 'object' || obj == null) throw new Error('not object');
    return obj;
  })) return attempts;
  let bytes;
  try { bytes = base64ToBytes(payload.trim()); }
  catch (err) { attempts.push({ label: 'base64', ok: false, error: err.message }); return attempts; }
  if (await tryDecode('JSON · gzip',         async () => JSON.parse(utf8Decode(await decompress(bytes, 'gzip')))))         return attempts;
  if (await tryDecode('JSON · deflate-raw',  async () => JSON.parse(utf8Decode(await decompress(bytes, 'deflate-raw'))))) return attempts;
  if (await tryDecode('JSON · brotli',       async () => JSON.parse(utf8Decode(await decompress(bytes, 'br')))))           return attempts;
  if (await tryDecode('Protobuf · raw',      async () => decodeSnippet(bytes)))                                           return attempts;
  if (await tryDecode('Protobuf · gzip',     async () => decodeSnippet(await decompress(bytes, 'gzip'))))                  return attempts;
  if (await tryDecode('Protobuf · brotli',   async () => decodeSnippet(await decompress(bytes, 'br'))))                    return attempts;
  return attempts;
};

// ------------------- view: shared --------------------------

const Tabs = (active, onChange) => {
  return el('div', { class: 'tabs', role: 'tablist' },
    el('button', {
      class: 'tab', role: 'tab',
      aria: { selected: active === 'send' },
      onclick: () => active !== 'send' && onChange('send'),
    }, 'Send'),
    el('button', {
      class: 'tab', role: 'tab',
      aria: { selected: active === 'receive' },
      onclick: () => active !== 'receive' && onChange('receive'),
    }, 'Receive'),
  );
};

// ------------------- view: send -----------------------------

const renderSend = () => {
  const doc = store.state.doc;
  const selected = encodings.find((e) => e.id === doc.encoding) || encodings[0];

  const field = (label, fieldName, opts = {}) => {
    const input = opts.textarea
      ? el('textarea', { rows: 4, data: { field: fieldName } })
      : el('input', { type: 'text', data: { field: fieldName } });
    const value = fieldName === 'tags' ? (doc.tags || []).join(', ') : (doc[fieldName] ?? '');
    input.value = value;
    input.addEventListener('input', () => {
      if (fieldName === 'tags') {
        const to = input.value.split(',').map((s) => s.trim()).filter(Boolean);
        store.dispatch(makeCommand('SET_TAGS', { from: doc.tags || [], to }));
      } else {
        const key = fieldName.toUpperCase();
        store.dispatch(makeCommand(`SET_${key}`, { from: doc[fieldName] || '', to: input.value }));
      }
      scheduleRecompute();
    });
    return el('div', { class: 'field' },
      el('label', { text: label }),
      input,
    );
  };

  const compareRows = encodings.map((e) => {
    if (e.error) {
      return el('div', { class: 'compare-row error', data: { id: e.id } },
        el('div', { class: 'name' },
          document.createTextNode(e.label),
          el('small', { text: e.sub }),
        ),
        el('div', { class: 'size', text: 'n/a' }),
        el('div', { class: 'ratio', text: e.error }),
      );
    }
    const sel = (selected && selected.id === e.id);
    const row = el('div', { class: 'compare-row', data: { id: e.id }, aria: { selected: sel } },
      el('div', { class: 'name' },
        document.createTextNode(e.label),
        el('small', { text: e.sub }),
      ),
      el('div', { class: 'size', text: fmtBytes(e.rawSize) }),
      el('div', { class: 'ratio', text: `QR: ${fmtBytes(e.qrSize)}` }),
    );
    if (!sel) {
      row.appendChild(el('button', {
        class: 'pick secondary',
        text: 'Use this',
        onclick: () => {
          store.dispatch(makeCommand('SET_ENCODING', { from: doc.encoding, to: e.id }));
          render();
        },
      }));
    }
    return row;
  });

  const canvas = el('canvas', { id: 'qr', width: 320, height: 320, 'aria-label': 'QR code' });
  const qrStatus = el('p', { class: 'status', id: 'qrStatus' });

  // Defer the actual QR draw until the canvas is in the DOM (so clientWidth resolves).
  queueMicrotask(() => drawSelectedQR(canvas, qrStatus, selected));

  return [
    el('h1', { text: 'share' }),
    el('p', { class: 'tagline', text: 'Encode a JSON snippet into a QR; compare Brotli & Protobuf.' }),
    Tabs(view, switchView),
    el('h2', { text: 'Snippet' }),
    field('Title', 'title'),
    field('Author', 'author'),
    field('Tags (comma-separated)', 'tags'),
    field('Content', 'content', { textarea: true }),
    el('div', { class: 'row' },
      el('button', { class: 'secondary', text: 'Reset to example',
        onclick: async () => { store.reset(); await recomputeEncodings(); } }),
    ),
    el('h2', { text: 'Compression comparison' }),
    el('div', { class: 'compare' }, ...compareRows),
    el('h2', {}, document.createTextNode(`QR · ${selected ? selected.label : ''}`)),
    el('div', { class: 'qr-canvas-wrap' }, canvas),
    qrStatus,
    el('footer', { text: 'data fits in QR · scan on the Receive tab' }),
  ];
};

const drawSelectedQR = (canvas, status, selected) => {
  if (!canvas || !status) return;
  if (!selected || selected.error) {
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    status.textContent = selected?.error || 'no encoding';
    status.classList.add('error');
    return;
  }
  try {
    const { matrix, version } = generateMatrix(selected.qrBytes, 'M');
    drawToCanvas(canvas, matrix, 4);
    status.textContent = `version ${version} · ${matrix.length}×${matrix.length} modules · ECC M · QR payload ${fmtBytes(selected.qrSize)}`;
    status.classList.remove('error');
  } catch (err) {
    status.textContent = `QR encode failed: ${err.message}`;
    status.classList.add('error');
  }
};

let recomputeTimer = null;
const scheduleRecompute = () => {
  clearTimeout(recomputeTimer);
  recomputeTimer = setTimeout(() => recomputeEncodings(), 200);
};

// ------------------- view: receive --------------------------

const renderReceive = () => {
  const r = received;
  const video = el('video', { id: 'cam', playsinline: '', muted: '' });
  // If the scanner is already running, re-attach its stream to the freshly
  // created video element — every render() replaces the node, so without this
  // the camera would keep running but point at an orphaned <video>.
  if (scanner && scanner.stream) {
    video.srcObject = scanner.stream;
    video.muted = true;
    video.setAttribute('playsinline', '');
    queueMicrotask(() => video.play().catch(() => {}));
    scanner.video = video;
  }
  const status = el('p', { class: `status ${scanError ? 'error' : ''}`, text: scanError || scanStatus || '' });

  const receivedBlock = r ? [
    el('h2', { text: 'Received' }),
    el('p', { class: 'muted' },
      document.createTextNode('decoded as '),
      el('span', { class: 'size-pill', text: r.format }),
    ),
    el('div', { class: 'received' }, el('pre', { text: JSON.stringify(r.snippet, null, 2) })),
    el('details', {},
      el('summary', { class: 'muted', text: `Raw payload (${r.raw.length} chars)` }),
      el('div', { class: 'received' }, el('pre', { text: r.raw })),
    ),
  ] : [];

  return [
    el('h1', { text: 'share' }),
    el('p', { class: 'tagline', text: 'Point your camera at a QR; we’ll try every decoding path.' }),
    Tabs(view, switchView),
    el('div', { class: 'video-wrap' },
      video,
      el('div', { class: 'overlay' }),
    ),
    el('div', { class: 'row' },
      el('button', {
        text: scanner ? 'Stop camera' : 'Start camera',
        onclick: () => toggleScanner(),
      }),
      el('button', {
        class: 'secondary', text: 'Clear',
        onclick: () => { received = null; scanStatus = ''; scanError = ''; render(); },
      }),
    ),
    status,
    ...receivedBlock,
    el('footer', { text: 'BarcodeDetector or vendored jsQR' }),
  ];
};

// ------------------- render dispatch -----------------------

const render = () => {
  clear(root);
  const nodes = view === 'send' ? renderSend() : renderReceive();
  for (const n of nodes) root.appendChild(n);
};

const switchView = async (next) => {
  if (next === view) return;
  if (scanner) await stopScanner();
  view = next;
  render();
};

// ------------------- scanner --------------------------------

const onDecoded = async (rawValue) => {
  if (!scanner) return;
  scanStatus = 'decoded, trying to interpret…';
  render();
  await stopScanner();
  const attempts = await decodeAttempts(rawValue);
  const winner = attempts.find((a) => a.ok);
  if (winner) {
    received = { format: winner.label, snippet: winner.snippet, raw: rawValue };
    scanStatus = `decoded as ${winner.label}`;
    scanError = '';
  } else {
    received = null;
    scanError = 'could not decode any known format';
    console.warn('decode attempts', attempts);
  }
  render();
};

const onScanError = (err) => {
  scanError = err?.message || String(err);
  render();
};

const toggleScanner = async () => {
  if (scanner) {
    await stopScanner();
    render();
    return;
  }
  const video = root.querySelector('#cam');
  if (!video) return;
  scanner = new QRScanner({ video, onDecode: onDecoded, onError: onScanError });
  scanStatus = 'starting camera…';
  scanError = '';
  try {
    await scanner.start();
    if (scanner) scanStatus = 'looking for a QR…';
  } catch (err) {
    scanError = err?.message || String(err);
    scanner = null;
  }
  render();
};

const stopScanner = async () => {
  if (!scanner) return;
  const s = scanner;
  scanner = null;
  await s.stop();
};

// ------------------- keyboard (undo/redo, headless) ---------

const isEditableTarget = (e) => {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
};

window.addEventListener('keydown', (e) => {
  const meta = e.metaKey || e.ctrlKey;
  if (!meta) return;
  if (e.key === 'z' || e.key === 'Z') {
    if (isEditableTarget(e)) return;
    e.preventDefault();
    if (e.shiftKey) store.redo(); else store.undo();
    scheduleRecompute();
  } else if (e.key === 'y' || e.key === 'Y') {
    if (isEditableTarget(e)) return;
    e.preventDefault();
    store.redo();
    scheduleRecompute();
  }
});

// ------------------- start ----------------------------------

const start = async () => {
  await store.ready;
  await recomputeEncodings();
};

start();
