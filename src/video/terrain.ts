/**
 * v24: Satellite image ko "documentary relief" mein badalna (gehra, kam rang, pahaar ubhre hue).
 * Ek baar chalta hai (≈0.3 sec) aur grayscale canvas banata hai; rang (blue / red / archive) draw ke waqt lagta hai.
 */
export function reliefFromRGBA(src: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const lum = new Float32Array(w * h);
  for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
    const r = src[p], g = src[p + 1], b = src[p + 2];
    lum[i] = (0.3 * r + 0.55 * g + 0.15 * b) / 255;
  }
  // halka blur (3x3) — shading ke liye
  const bl = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    bl[i] = (lum[i] * 4 + lum[i - 1] + lum[i + 1] + lum[i - w] + lum[i + w]) / 8;
  }
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    // roshni upar-left se: gradient se pahaar jaisa shading
    const sh = (bl[i - w - 1] + bl[i - 1] + bl[i - w] - bl[i + w + 1] - bl[i + 1] - bl[i + w]) * 2.4;
    const base = Math.pow(lum[i], 0.78);
    const p4 = i * 4;
    const r = src[p4], g = src[p4 + 1], b = src[p4 + 2];
    const ratio = (r + g) / (2 * b + 20);
    const land = Math.max(0, Math.min(1, (ratio - 0.7) * 1.6));
    const v = Math.pow(Math.max(0, Math.min(1, base * 0.7 + Math.max(-0.16, Math.min(0.2, sh * 0.5)) + 0.07 + land * 0.24)), 0.88);
    const o = i * 4;
    const c = Math.round(255 * v);
    out[o] = c; out[o + 1] = c; out[o + 2] = c; out[o + 3] = 255;
  }
  return out;
}
