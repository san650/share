// QR code generation backed by ./vendor/qrcode.mjs (Kazuhiko Arase, MIT).
//
// `generateMatrix(bytes)` accepts a Uint8Array. We convert the bytes to a
// Latin-1 binary string (one byte per char) and feed it to the library's
// Byte mode. This stores the bytes verbatim inside the QR — UTF-8 strings,
// base64 ASCII, and protobuf bytes all round-trip correctly.

import qrcode from './vendor/qrcode.mjs';

const bytesToBinaryString = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return s;
};

const fit = (data, ecLevel) => {
  for (let typeNumber = 1; typeNumber <= 40; typeNumber++) {
    try {
      const qr = qrcode(typeNumber, ecLevel);
      qr.addData(data, 'Byte');
      qr.make();
      return qr;
    } catch (err) {
      if (typeNumber === 40) throw err;
    }
  }
  throw new Error('QR data overflow');
};

export const generateMatrix = (bytes, ecLevel = 'M') => {
  const qr = fit(bytesToBinaryString(bytes), ecLevel);
  const n = qr.getModuleCount();
  const matrix = new Array(n);
  for (let r = 0; r < n; r++) {
    matrix[r] = new Array(n);
    for (let c = 0; c < n; c++) matrix[r][c] = qr.isDark(r, c);
  }
  return { matrix, size: n, version: (n - 17) / 4 };
};

export const drawToCanvas = (canvas, matrix, quiet = 4) => {
  const size = matrix.length;
  const totalModules = size + quiet * 2;
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const cssSize = canvas.clientWidth || 320;
  const modulePx = Math.max(2, Math.floor(cssSize * dpr / totalModules));
  const pxSize = modulePx * totalModules;
  canvas.width = pxSize;
  canvas.height = pxSize;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, pxSize, pxSize);
  ctx.fillStyle = '#000000';
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (matrix[r][c]) {
        ctx.fillRect((c + quiet) * modulePx, (r + quiet) * modulePx, modulePx, modulePx);
      }
    }
  }
};
