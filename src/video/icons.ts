/** v24: vector illustrations (offline) — White House, Capitol, kitab, jahaz, chip … Asli photo na ho to ye card ke andar lagti hain. */
import type { Ctx } from './draw';

type D = (c: Ctx, x: number, y: number, w: number, h: number) => void;
const stroke = (c: Ctx, col: string, lw: number) => { c.strokeStyle = col; c.lineWidth = lw; c.lineJoin = 'round'; c.lineCap = 'round'; };

const whitehouse: D = (c, x, y, w, h) => {
  const u = w / 100;
  c.fillStyle = '#eef1f5';
  c.fillRect(x + 10 * u, y + h * 0.58, 80 * u, h * 0.26); // body
  c.fillRect(x + 30 * u, y + h * 0.45, 40 * u, h * 0.14); // upper
  c.beginPath(); c.moveTo(x + 36 * u, y + h * 0.45); c.lineTo(x + 50 * u, y + h * 0.34); c.lineTo(x + 64 * u, y + h * 0.45); c.closePath(); c.fill(); // pediment
  c.fillStyle = '#c8cfd9';
  for (let i = 0; i < 6; i++) c.fillRect(x + (36 + i * 5.6) * u, y + h * 0.46, 1.6 * u, h * 0.13);
  c.fillStyle = '#7e8a9a';
  for (let i = 0; i < 9; i++) { c.fillRect(x + (14 + i * 8.6) * u, y + h * 0.63, 4 * u, h * 0.09); }
  c.fillStyle = '#4b6b4a'; c.fillRect(x, y + h * 0.84, w, h * 0.16);
};
const capitol: D = (c, x, y, w, h) => {
  const u = w / 100;
  c.fillStyle = '#eef1f5';
  c.fillRect(x + 6 * u, y + h * 0.66, 88 * u, h * 0.18); // wings
  c.fillRect(x + 28 * u, y + h * 0.56, 44 * u, h * 0.12);
  c.fillRect(x + 36 * u, y + h * 0.46, 28 * u, h * 0.1); // drum
  c.beginPath(); c.ellipse(x + 50 * u, y + h * 0.46, 15 * u, h * 0.2, 0, Math.PI, 0); c.fill(); // dome
  c.fillRect(x + 49 * u, y + h * 0.12, 2 * u, h * 0.1);
  c.fillStyle = '#c8cfd9';
  for (let i = 0; i < 7; i++) c.fillRect(x + (30 + i * 6.2) * u, y + h * 0.57, 1.6 * u, h * 0.1);
  c.fillStyle = '#7e8a9a';
  for (let i = 0; i < 12; i++) c.fillRect(x + (10 + i * 7.2) * u, y + h * 0.7, 3.4 * u, h * 0.08);
  c.fillStyle = '#4b6b4a'; c.fillRect(x, y + h * 0.84, w, h * 0.16);
};
const book: D = (c, x, y, w, h) => {
  const cx = x + w / 2, cy = y + h / 2, bw = w * 0.34, bh = h * 0.5;
  c.fillStyle = '#f6efe0';
  c.beginPath(); c.moveTo(cx, cy - bh * 0.5); c.quadraticCurveTo(cx - bw * 0.6, cy - bh * 0.7, cx - bw, cy - bh * 0.4); c.lineTo(cx - bw, cy + bh * 0.5); c.quadraticCurveTo(cx - bw * 0.6, cy + bh * 0.25, cx, cy + bh * 0.55); c.closePath(); c.fill();
  c.beginPath(); c.moveTo(cx, cy - bh * 0.5); c.quadraticCurveTo(cx + bw * 0.6, cy - bh * 0.7, cx + bw, cy - bh * 0.4); c.lineTo(cx + bw, cy + bh * 0.5); c.quadraticCurveTo(cx + bw * 0.6, cy + bh * 0.25, cx, cy + bh * 0.55); c.closePath(); c.fill();
  stroke(c, '#b08a4a', Math.max(1, w * 0.012)); for (let i = 0; i < 4; i++) { const yy = cy - bh * 0.2 + i * bh * 0.14; c.beginPath(); c.moveTo(cx - bw * 0.85, yy); c.lineTo(cx - bw * 0.15, yy + bh * 0.04); c.moveTo(cx + bw * 0.15, yy + bh * 0.04); c.lineTo(cx + bw * 0.85, yy); c.stroke(); }
};
export const planePath = (c: Ctx, s: number) => {
  c.beginPath();
  c.moveTo(s * 1.0, 0); c.lineTo(s * 0.35, s * 0.1); c.lineTo(-s * 0.15, s * 0.78); c.lineTo(-s * 0.32, s * 0.7); c.lineTo(-s * 0.1, s * 0.12);
  c.lineTo(-s * 0.62, s * 0.08); c.lineTo(-s * 0.8, s * 0.3); c.lineTo(-s * 0.9, s * 0.26); c.lineTo(-s * 0.8, 0);
  c.lineTo(-s * 0.9, -s * 0.26); c.lineTo(-s * 0.8, -s * 0.3); c.lineTo(-s * 0.62, -s * 0.08); c.lineTo(-s * 0.1, -s * 0.12);
  c.lineTo(-s * 0.32, -s * 0.7); c.lineTo(-s * 0.15, -s * 0.78); c.lineTo(s * 0.35, -s * 0.1); c.closePath();
};
const plane: D = (c, x, y, w, h) => { c.save(); c.translate(x + w / 2, y + h / 2); c.rotate(-0.35); c.fillStyle = '#f2f6fb'; planePath(c, Math.min(w, h) * 0.38); c.fill(); c.restore(); };
const chip: D = (c, x, y, w, h) => {
  const s = Math.min(w, h) * 0.5, cx = x + w / 2, cy = y + h / 2;
  stroke(c, '#c9d6e6', s * 0.04);
  for (let i = -3; i <= 3; i++) { c.beginPath(); c.moveTo(cx + i * s * 0.2, cy - s * 0.62); c.lineTo(cx + i * s * 0.2, cy - s * 0.42); c.moveTo(cx + i * s * 0.2, cy + s * 0.42); c.lineTo(cx + i * s * 0.2, cy + s * 0.62); c.moveTo(cx - s * 0.62, cy + i * s * 0.2); c.lineTo(cx - s * 0.42, cy + i * s * 0.2); c.moveTo(cx + s * 0.42, cy + i * s * 0.2); c.lineTo(cx + s * 0.62, cy + i * s * 0.2); c.stroke(); }
  c.fillStyle = '#233042'; c.fillRect(cx - s * 0.42, cy - s * 0.42, s * 0.84, s * 0.84);
  c.strokeStyle = '#76b900'; c.lineWidth = s * 0.05; c.strokeRect(cx - s * 0.42, cy - s * 0.42, s * 0.84, s * 0.84);
  c.fillStyle = '#76b900'; c.fillRect(cx - s * 0.18, cy - s * 0.18, s * 0.36, s * 0.36);
};
const office: D = (c, x, y, w, h) => {
  const bw = w * 0.34, bh = h * 0.62, bx = x + w / 2 - bw / 2, by = y + h * 0.2;
  c.fillStyle = '#c9d3df'; c.fillRect(bx, by, bw, bh);
  c.fillStyle = '#5b7391';
  for (let r = 0; r < 6; r++) for (let q = 0; q < 3; q++) c.fillRect(bx + bw * (0.12 + q * 0.3), by + bh * (0.07 + r * 0.15), bw * 0.2, bh * 0.08);
  c.fillStyle = '#8fa1b6'; c.fillRect(bx - bw * 0.35, by + bh * 0.4, bw * 0.35, bh * 0.6);
};
const hotel: D = (c, x, y, w, h) => {
  const cx = x + w / 2, cy = y + h / 2, s = Math.min(w, h);
  c.fillStyle = '#e8d9bd'; c.fillRect(cx - s * 0.34, cy - s * 0.02, s * 0.68, s * 0.2);
  c.fillStyle = '#c9a56a'; c.fillRect(cx - s * 0.34, cy - s * 0.26, s * 0.1, s * 0.46); c.fillRect(cx + s * 0.24, cy + s * 0.18, s * 0.1, s * 0.12);
  c.fillStyle = '#f4ecd8'; c.beginPath(); c.arc(cx - s * 0.12, cy - s * 0.07, s * 0.08, 0, Math.PI * 2); c.fill(); c.fillRect(cx - s * 0.02, cy - s * 0.12, s * 0.28, s * 0.12);
};
const doc: D = (c, x, y, w, h) => {
  const s = Math.min(w, h), cx = x + w / 2, cy = y + h / 2;
  c.fillStyle = '#f7f7f2'; c.fillRect(cx - s * 0.22, cy - s * 0.3, s * 0.44, s * 0.6);
  stroke(c, '#90a0b3', s * 0.018); for (let i = 0; i < 6; i++) { c.beginPath(); c.moveTo(cx - s * 0.15, cy - s * 0.2 + i * s * 0.08); c.lineTo(cx + s * (i === 5 ? 0.04 : 0.15), cy - s * 0.2 + i * s * 0.08); c.stroke(); }
  c.fillStyle = '#d33'; c.fillRect(cx + s * 0.02, cy + s * 0.14, s * 0.16, s * 0.08);
};
const shield: D = (c, x, y, w, h) => {
  const s = Math.min(w, h) * 0.5, cx = x + w / 2, cy = y + h / 2;
  c.fillStyle = '#2e5ea8'; c.beginPath(); c.moveTo(cx, cy - s * 0.8); c.lineTo(cx + s * 0.62, cy - s * 0.55); c.lineTo(cx + s * 0.55, cy + s * 0.15); c.quadraticCurveTo(cx + s * 0.45, cy + s * 0.6, cx, cy + s * 0.85); c.quadraticCurveTo(cx - s * 0.45, cy + s * 0.6, cx - s * 0.55, cy + s * 0.15); c.lineTo(cx - s * 0.62, cy - s * 0.55); c.closePath(); c.fill();
  stroke(c, '#e8f0ff', s * 0.09); c.beginPath(); c.moveTo(cx - s * 0.25, cy); c.lineTo(cx - s * 0.05, cy + s * 0.22); c.lineTo(cx + s * 0.3, cy - s * 0.2); c.stroke();
};
const coin: D = (c, x, y, w, h) => {
  const s = Math.min(w, h) * 0.3, cx = x + w / 2, cy = y + h / 2;
  c.fillStyle = '#e8b730'; c.beginPath(); c.arc(cx, cy, s, 0, Math.PI * 2); c.fill();
  c.strokeStyle = '#b8860b'; c.lineWidth = s * 0.12; c.beginPath(); c.arc(cx, cy, s * 0.78, 0, Math.PI * 2); c.stroke();
  c.fillStyle = '#8a6508'; c.font = `700 ${s * 1.1}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('$', cx, cy + s * 0.04);
};
const phone: D = (c, x, y, w, h) => {
  const s = Math.min(w, h), cx = x + w / 2, cy = y + h / 2;
  c.fillStyle = '#1b2430'; c.fillRect(cx - s * 0.16, cy - s * 0.32, s * 0.32, s * 0.64);
  c.fillStyle = '#4cc2ff'; c.fillRect(cx - s * 0.13, cy - s * 0.27, s * 0.26, s * 0.5);
};
const car: D = (c, x, y, w, h) => {
  const s = Math.min(w, h), cx = x + w / 2, cy = y + h / 2;
  c.fillStyle = '#d6332b'; c.beginPath(); c.moveTo(cx - s * 0.36, cy + s * 0.08); c.lineTo(cx - s * 0.28, cy - s * 0.08); c.lineTo(cx - s * 0.12, cy - s * 0.18); c.lineTo(cx + s * 0.14, cy - s * 0.18); c.lineTo(cx + s * 0.28, cy - s * 0.02); c.lineTo(cx + s * 0.38, cy + s * 0.08); c.lineTo(cx + s * 0.36, cy + s * 0.16); c.lineTo(cx - s * 0.36, cy + s * 0.16); c.closePath(); c.fill();
  c.fillStyle = '#111'; for (const dx of [-0.2, 0.2]) { c.beginPath(); c.arc(cx + s * dx, cy + s * 0.16, s * 0.07, 0, Math.PI * 2); c.fill(); }
};
const rocket: D = (c, x, y, w, h) => {
  const s = Math.min(w, h), cx = x + w / 2, cy = y + h / 2;
  c.save(); c.translate(cx, cy); c.rotate(0.6);
  c.fillStyle = '#eef2f7'; c.beginPath(); c.moveTo(0, -s * 0.38); c.quadraticCurveTo(s * 0.14, -s * 0.2, s * 0.1, s * 0.22); c.lineTo(-s * 0.1, s * 0.22); c.quadraticCurveTo(-s * 0.14, -s * 0.2, 0, -s * 0.38); c.fill();
  c.fillStyle = '#d6332b'; c.beginPath(); c.moveTo(-s * 0.1, s * 0.1); c.lineTo(-s * 0.22, s * 0.3); c.lineTo(-s * 0.1, s * 0.22); c.fill(); c.beginPath(); c.moveTo(s * 0.1, s * 0.1); c.lineTo(s * 0.22, s * 0.3); c.lineTo(s * 0.1, s * 0.22); c.fill();
  c.fillStyle = '#4cc2ff'; c.beginPath(); c.arc(0, -s * 0.1, s * 0.05, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#ffb02e'; c.beginPath(); c.moveTo(-s * 0.06, s * 0.22); c.lineTo(0, s * 0.42); c.lineTo(s * 0.06, s * 0.22); c.fill();
  c.restore();
};
const camera: D = (c, x, y, w, h) => {
  const s = Math.min(w, h), cx = x + w / 2, cy = y + h / 2;
  c.fillStyle = '#26303d'; c.fillRect(cx - s * 0.3, cy - s * 0.16, s * 0.6, s * 0.34); c.fillRect(cx - s * 0.12, cy - s * 0.24, s * 0.24, s * 0.08);
  c.fillStyle = '#9fb3c8'; c.beginPath(); c.arc(cx, cy + s * 0.01, s * 0.11, 0, Math.PI * 2); c.fill();
};
const globe: D = (c, x, y, w, h) => {
  const s = Math.min(w, h) * 0.34, cx = x + w / 2, cy = y + h / 2;
  c.fillStyle = '#1f6fb5'; c.beginPath(); c.arc(cx, cy, s, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#4fa86a'; c.beginPath(); c.ellipse(cx - s * 0.25, cy - s * 0.1, s * 0.3, s * 0.4, 0.4, 0, Math.PI * 2); c.fill(); c.beginPath(); c.ellipse(cx + s * 0.35, cy + s * 0.2, s * 0.2, s * 0.3, -0.3, 0, Math.PI * 2); c.fill();
  stroke(c, 'rgba(255,255,255,.35)', s * 0.05); c.beginPath(); c.arc(cx, cy, s, 0, Math.PI * 2); c.stroke();
};
const generic: D = (c, x, y, w, h) => {
  const s = Math.min(w, h) * 0.2, cx = x + w / 2, cy = y + h / 2;
  stroke(c, '#c9d6e6', s * 0.22); c.beginPath(); c.arc(cx, cy, s, 0, Math.PI * 2); c.stroke();
};

export const ICON_DRAW: Record<string, D> = { 'white house': whitehouse, 'us capitol': capitol, book, plane, chip, office, hotel, doc, shield, coin, phone, car, rocket, camera, globe };
export function drawIcon(c: Ctx, name: string | undefined, x: number, y: number, w: number, h: number) {
  (ICON_DRAW[(name || '').toLowerCase()] || generic)(c, x, y, w, h);
}
export const ICON_SKY: Record<string, [string, string]> = { 'white house': ['#8fc3ea', '#dff0fb'], 'us capitol': ['#8fc3ea', '#dff0fb'] };

/** chhote jhande (sirf wo jinke rang pakke hain) */
export function drawFlag(c: Ctx, country: string, x: number, y: number, w: number, h: number) {
  const k = country.toLowerCase();
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  if (k.includes('pakistan')) {
    c.fillStyle = '#01411c'; c.fillRect(x, y, w, h); c.fillStyle = '#fff'; c.fillRect(x, y, w * 0.25, h);
    const cx = x + w * 0.62, cy = y + h * 0.5, r = h * 0.3;
    c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill();
    c.beginPath(); c.arc(cx + r * 0.28, cy - r * 0.08, r * 0.82, 0, Math.PI * 2); c.fillStyle = '#01411c'; c.fill();
    c.fillStyle = '#fff'; c.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.16 : r * 0.36; const px = cx + r * 0.62 + Math.cos(a - 0.5) * rr, py = cy - r * 0.45 + Math.sin(a - 0.5) * rr; if (i) c.lineTo(px, py); else c.moveTo(px, py); }
    c.closePath(); c.fill();
  } else if (k.includes('united states') || k === 'usa' || k === 'us') {
    for (let i = 0; i < 13; i++) { c.fillStyle = i % 2 ? '#fff' : '#b22234'; c.fillRect(x, y + (h / 13) * i, w, h / 13 + 0.5); }
    c.fillStyle = '#3c3b6e'; c.fillRect(x, y, w * 0.4, (h / 13) * 7);
    c.fillStyle = '#fff';
    for (let r = 0; r < 5; r++) for (let q = 0; q < 6; q++) { c.beginPath(); c.arc(x + w * (0.035 + q * 0.065), y + (h / 13) * (0.9 + r * 1.35), h * 0.012, 0, Math.PI * 2); c.fill(); }
  } else if (k.includes('india')) {
    c.fillStyle = '#ff9933'; c.fillRect(x, y, w, h / 3); c.fillStyle = '#fff'; c.fillRect(x, y + h / 3, w, h / 3); c.fillStyle = '#138808'; c.fillRect(x, y + (2 * h) / 3, w, h / 3);
    c.strokeStyle = '#000080'; c.lineWidth = h * 0.015; c.beginPath(); c.arc(x + w / 2, y + h / 2, h * 0.1, 0, Math.PI * 2); c.stroke();
  } else {
    c.fillStyle = '#243447'; c.fillRect(x, y, w, h); stroke(c, '#7a8da3', h * 0.02); c.strokeRect(x + h * 0.04, y + h * 0.04, w - h * 0.08, h * 0.92);
  }
  c.restore();
}
