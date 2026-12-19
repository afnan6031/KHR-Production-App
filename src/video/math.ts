import type { CamKey, Ease } from './types';

export const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const easeFn = (e: Ease | undefined, t: number) => {
  const x = clamp(t);
  switch (e) {
    case 'in': return x * x * x;
    case 'out': return 1 - Math.pow(1 - x, 3);
    case 'linear': return x;
    default: return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }
};
export const easeOutBack = (t: number) => { const c1 = 1.70158, c3 = c1 + 1; const x = clamp(t); return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
export const wrapLon = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

/** camera: keyframes ke beech (lon/lat seedha, vspan log-scale mein) */
export function camAt(keys: CamKey[], t: number): { lon: number; lat: number; vspan: number } {
  if (!keys.length) return { lon: 10, lat: 25, vspan: 120 };
  if (t <= keys[0].t) return keys[0];
  const last = keys[keys.length - 1];
  if (t >= last.t) return last;
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1].t <= t) i++;
  const a = keys[i], b = keys[i + 1];
  const u = easeFn(b.ease, (t - a.t) / Math.max(1e-6, b.t - a.t));
  const dl = wrapLon(b.lon - a.lon);
  return { lon: a.lon + dl * u, lat: lerp(a.lat, b.lat, u), vspan: Math.exp(lerp(Math.log(a.vspan), Math.log(b.vspan), u)) };
}

export interface View { W: number; H: number }
/** lon/lat → screen (camera ke hisaab se). x-scale lat ke cos se theek hota hai */
export function project(cam: { lon: number; lat: number; vspan: number }, v: View, lon: number, lat: number): { x: number; y: number } {
  const py = v.H / cam.vspan;
  const px = py * Math.cos((clamp(cam.lat, -75, 75) * Math.PI) / 180);
  return { x: v.W / 2 + wrapLon(lon - cam.lon) * px, y: v.H / 2 - (lat - cam.lat) * py };
}
export const scaleOf = (cam: { lat: number; vspan: number }, v: View) => {
  const py = v.H / cam.vspan;
  return { px: py * Math.cos((clamp(cam.lat, -75, 75) * Math.PI) / 180), py };
};

/** bade daayre (great-circle) ka raasta */
export function gcPoint(a: { lon: number; lat: number }, b: { lon: number; lat: number }, u: number): { lon: number; lat: number } {
  const r = Math.PI / 180;
  const p1 = a.lat * r, l1 = a.lon * r, p2 = b.lat * r, l2 = b.lon * r;
  const d = 2 * Math.asin(Math.sqrt(Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2));
  if (d < 1e-6) return { lon: a.lon, lat: a.lat };
  const A = Math.sin((1 - u) * d) / Math.sin(d), B = Math.sin(u * d) / Math.sin(d);
  const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2);
  const y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2);
  const z = A * Math.sin(p1) + B * Math.sin(p2);
  return { lat: Math.atan2(z, Math.sqrt(x * x + y * y)) / r, lon: Math.atan2(y, x) / r };
}
export const distDeg = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) => Math.hypot(wrapLon(a.lon - b.lon) * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180), a.lat - b.lat);

/** bbox ko view mein fit karne ke liye vspan (aspect ke hisaab se) */
export function fitVspan(w: number, h: number, latC: number, aspect: number, pad = 1.45): number {
  const cos = Math.cos((clamp(latC, -75, 75) * Math.PI) / 180);
  return Math.max(h * pad, (w * cos * pad) / aspect, 0.6);
}

/** map par safar ka raasta: seedha (lon/lat) + ooper ki taraf halka arc — flat map par theek dikhta hai */
export function routePt(a: { lon: number; lat: number }, b: { lon: number; lat: number }, u: number): { lon: number; lat: number } {
  const dl = wrapLon(b.lon - a.lon);
  const dist = Math.hypot(dl * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180), b.lat - a.lat);
  return { lon: a.lon + dl * u, lat: lerp(a.lat, b.lat, u) + Math.sin(u * Math.PI) * dist * 0.1 };
}
