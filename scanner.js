// QR scanner: prefers the platform BarcodeDetector, falls back to vendored jsQR.

let jsQRPromise = null;

const loadJsQR = () => {
  if (jsQRPromise) return jsQRPromise;
  jsQRPromise = new Promise((resolve, reject) => {
    if (window.jsQR) return resolve(window.jsQR);
    const s = document.createElement('script');
    s.src = './vendor/jsQR.js';
    s.onload = () => resolve(window.jsQR);
    s.onerror = () => reject(new Error('Failed to load jsQR'));
    document.head.appendChild(s);
  });
  return jsQRPromise;
};

const supportsBarcodeDetector = () => {
  if (typeof window.BarcodeDetector !== 'function') return false;
  return true;
};

export class QRScanner {
  constructor({ video, onDecode, onError }) {
    this.video = video;
    this.onDecode = onDecode;
    this.onError = onError || (() => {});
    this.stream = null;
    this.running = false;
    this.detector = null;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
  }

  async start() {
    if (this.running) return;
    this.running = true;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
    } catch (err) {
      this.running = false;
      this.onError(err);
      return;
    }
    this.video.srcObject = this.stream;
    this.video.setAttribute('playsinline', '');
    this.video.muted = true;
    try { await this.video.play(); } catch {}

    if (supportsBarcodeDetector()) {
      try {
        this.detector = new BarcodeDetector({ formats: ['qr_code'] });
      } catch {
        this.detector = null;
      }
    }
    if (!this.detector) {
      try { await loadJsQR(); } catch (err) { this.onError(err); return; }
    }
    this.#tick();
  }

  async stop() {
    this.running = false;
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }
    if (this.video) {
      try { this.video.pause(); } catch {}
      this.video.srcObject = null;
    }
  }

  async #tick() {
    if (!this.running) return;
    try {
      const v = this.video;
      if (v.readyState >= 2 && v.videoWidth > 0) {
        if (this.detector) {
          const codes = await this.detector.detect(v);
          if (codes && codes.length > 0) {
            this.onDecode(codes[0].rawValue);
          }
        } else if (window.jsQR) {
          const w = v.videoWidth;
          const h = v.videoHeight;
          this.canvas.width = w;
          this.canvas.height = h;
          this.ctx.drawImage(v, 0, 0, w, h);
          const img = this.ctx.getImageData(0, 0, w, h);
          const code = window.jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
          if (code) this.onDecode(code.data);
        }
      }
    } catch (err) {
      this.onError(err);
    }
    if (this.running) requestAnimationFrame(() => this.#tick());
  }
}
