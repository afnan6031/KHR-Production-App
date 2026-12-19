/**
 * v24: Frame renderer — renderFrame(ctx, plan, t) ek hi function hai; preview aur export dono yahi use karte hain,
 * isliye jo preview mein dikhta hai wahi MP4 mein aata hai. Kuch bhi random nahi: har frame sirf waqt t par depend karta hai.
 */
import { BODY, HEAD, SERIF, initials, measure, rgba, rrect, text, wrap, type Ctx } from './draw';
import type { GeoData, GeoFeat } from './geo';
import { featOf } from './geo';
import { drawFlag, drawIcon, ICON_SKY, planePath } from './icons';
import { camAt, clamp, easeFn, easeOutBack, lerp, project, routePt, scaleOf } from './math';
import type { Layer, Palette, Plan } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface Assets {
  /** grayscale relief (equirectangular, poori duniya) */
  terrain: any | null;
  geo: GeoData | null;
  img: (id: string) => any | null;
  /** video clip ka frame (Shorts / clip layer) */
  videoFrame?: (id: string, t: number) => any | null;
  grain?: any | null;
  /** offscreen canvas banane ka tareeqa (background cache ke liye) */
  makeCanvas?: (w: number, h: number) => any;
}

interface Grade { tint: string; accent: string; ocean: string; land: number; vig: number; sepia: number; text: string }
const GRADES: Record<Palette, Grade> = {
  blue: { tint: '#5b86c9', accent: '#4cc2ff', ocean: '#050b17', land: 0.9, vig: 0.62, sepia: 0, text: '#ffffff' },
  red: { tint: '#c24b3f', accent: '#ff4a3d', ocean: '#0b0506', land: 0.78, vig: 0.7, sepia: 0, text: '#ffffff' },
  archive: { tint: '#d6b27c', accent: '#b4532f', ocean: '#cdb58a', land: 1, vig: 0.5, sepia: 1, text: '#3a2a16' },
  night: { tint: '#33406b', accent: '#8aa4ff', ocean: '#04060d', land: 0.5, vig: 0.6, sepia: 0, text: '#ffffff' }
};
const mix = (a: string, b: string, t: number) => {
  const pa = /^#(..)(..)(..)$/.exec(a), pb = /^#(..)(..)(..)$/.exec(b);
  if (!pa || !pb) return a;
  const c = (i: number) => Math.round(lerp(parseInt(pa[i], 16), parseInt(pb[i], 16), t)).toString(16).padStart(2, '0');
  return '#' + c(1) + c(2) + c(3);
};
function gradeAt(plan: Plan, t: number): Grade {
  const sc = plan.scenes;
  let i = 0;
  for (let k = 0; k < sc.length; k++) if (t >= sc[k].t0) i = k;
  const cur = GRADES[sc[i]?.palette || 'blue'];
  const nxt = sc[i + 1];
  const FADE = 0.7;
  if (nxt && t > nxt.t0 - FADE) {
    const u = easeFn('inout', (t - (nxt.t0 - FADE)) / FADE);
    const n = GRADES[nxt.palette];
    return { tint: mix(cur.tint, n.tint, u), accent: mix(cur.accent, n.accent, u), ocean: mix(cur.ocean, n.ocean, u), land: lerp(cur.land, n.land, u), vig: lerp(cur.vig, n.vig, u), sepia: lerp(cur.sepia, n.sepia, u), text: mix(cur.text, n.text, u) };
  }
  return cur;
}

const appear = (t: number, l: { t0: number; t1: number }, inD = 0.45, outD = 0.4) => {
  const a = clamp((t - l.t0) / inD), b = clamp((l.t1 - t) / outD);
  return { a: easeFn('out', a), k: a, o: easeFn('out', Math.min(a, b)) };
};

/* ---------------- map ---------------- */
function drawTerrain(ctx: Ctx, img: any, cam: { lon: number; lat: number; vspan: number }, W: number, H: number, alpha: number) {
  const iw: number = img.width, ih: number = img.height;
  const { px, py } = scaleOf(cam, { W, H });
  const lonL = cam.lon - W / 2 / px, lonR = cam.lon + W / 2 / px;
  const latT = Math.min(90, cam.lat + H / 2 / py), latB = Math.max(-90, cam.lat - H / 2 / py);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = true;
  (ctx as any).imageSmoothingQuality = 'high';
  for (let k = -1; k <= 1; k++) {
    const l0 = Math.max(lonL, -180 + k * 360), l1 = Math.min(lonR, 180 + k * 360);
    if (l1 <= l0) continue;
    const sx = ((l0 - k * 360) + 180) / 360 * iw, sw = ((l1 - l0) / 360) * iw;
    const sy = ((90 - latT) / 180) * ih, sh = ((latT - latB) / 180) * ih;
    const dx = W / 2 + (l0 - cam.lon) * px - 0.6, dw = (l1 - l0) * px + 1.2;
    const dy = H / 2 - (latT - cam.lat) * py, dh = (latT - latB) * py;
    if (sw > 0 && sh > 0) ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
  }
  ctx.restore();
}

function ringPath(ctx: Ctx, ring: Float32Array, cam: any, v: { W: number; H: number }, shift: number, closeIt = true, stride = 1): number {
  const { px, py } = scaleOf(cam, v);
  let len = 0, lx = 0, ly = 0;
  const st = Math.max(1, stride) * 2;
  for (let i = 0; i < ring.length; i += i + st >= ring.length && i < ring.length - 2 ? ring.length - 2 - i : st) {
    const x = v.W / 2 + (ring[i] + shift - cam.lon) * px, y = v.H / 2 - (ring[i + 1] - cam.lat) * py;
    if (i === 0) ctx.moveTo(x, y); else { ctx.lineTo(x, y); len += Math.hypot(x - lx, y - ly); }
    lx = x; ly = y;
  }
  if (closeIt) ctx.closePath();
  return len;
}
const shiftFor = (f: GeoFeat, camLon: number) => { const c = (f.main[0] + f.main[2]) / 2; return Math.round((camLon - c) / 360) * 360; };
const visible = (f: GeoFeat, cam: any, v: { W: number; H: number }, shift: number) => {
  const { px, py } = scaleOf(cam, v);
  const x0 = v.W / 2 + (f.bbox[0] + shift - cam.lon) * px, x1 = v.W / 2 + (f.bbox[2] + shift - cam.lon) * px;
  const y0 = v.H / 2 - (f.bbox[3] - cam.lat) * py, y1 = v.H / 2 - (f.bbox[1] - cam.lat) * py;
  return x1 > -20 && x0 < v.W + 20 && y1 > -20 && y0 < v.H + 20;
};

function drawBorders(ctx: Ctx, geo: GeoData, cam: any, W: number, H: number, S: number, g: Grade) {
  const v = { W, H };
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = rgba(g.sepia ? '#6b4a2a' : '#9fb8e0', g.sepia ? 0.35 : cam.vspan > 90 ? 0.1 : 0.2);
  ctx.lineWidth = Math.max(0.6, 0.9 * S);
  const stride = cam.vspan > 100 ? 4 : cam.vspan > 45 ? 2 : 1;
  ctx.beginPath();
  for (const f of geo.countries) {
    const sh = shiftFor(f, cam.lon);
    if (!visible(f, cam, v, sh)) continue;
    for (const poly of f.polys) ringPath(ctx, poly[0], cam, v, sh, true, stride);
  }
  ctx.stroke();
  if (cam.vspan < 40) {
    ctx.strokeStyle = rgba(g.sepia ? '#6b4a2a' : '#9fb8e0', 0.11);
    ctx.lineWidth = Math.max(0.5, 0.7 * S);
    ctx.beginPath();
    for (const f of geo.states) { const sh = shiftFor(f, cam.lon); if (!visible(f, cam, v, sh)) continue; for (const poly of f.polys) ringPath(ctx, poly[0], cam, v, sh); }
    ctx.stroke();
  }
  ctx.restore();
}

let bgCache: { canvas: any; key: string; w: number; h: number } | null = null;
function drawBackground(ctx: Ctx, plan: Plan, t: number, W: number, H: number, S: number, A: Assets, g: Grade) {
  const cam = camAt(plan.scenes[0]?.cam || [], t);
  const sc0 = plan.scenes.find((s) => t >= s.t0 && t < s.t1) || plan.scenes[0];
  if (!A.makeCanvas) return paintBackground(ctx, cam, sc0?.bg, W, H, S, A, g);
  const key = [W, H, cam.lon.toFixed(4), cam.lat.toFixed(4), cam.vspan.toFixed(4), sc0?.bg, g.tint, g.ocean, g.land.toFixed(3), g.sepia.toFixed(3)].join('|');
  if (!bgCache || bgCache.w !== W || bgCache.h !== H) bgCache = { canvas: A.makeCanvas(W, H), key: '', w: W, h: H };
  if (bgCache.key !== key) {
    paintBackground(bgCache.canvas.getContext('2d'), cam, sc0?.bg, W, H, S, A, g);
    bgCache.key = key;
  }
  ctx.drawImage(bgCache.canvas, 0, 0);
}

function paintBackground(ctx: Ctx, cam: { lon: number; lat: number; vspan: number }, bg: string | undefined, W: number, H: number, S: number, A: Assets, g: Grade) {
  ctx.fillStyle = g.ocean;
  ctx.fillRect(0, 0, W, H);
  if (bg === 'dark' || !A.terrain) {
    const gr = ctx.createRadialGradient(W * 0.5, H * 0.45, 0, W * 0.5, H * 0.5, Math.max(W, H) * 0.75);
    gr.addColorStop(0, mix(g.ocean, g.tint, 0.28)); gr.addColorStop(1, g.ocean);
    ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
    return;
  }
  drawTerrain(ctx, A.terrain, cam, W, H, 1);
  // rang: multiply tint, phir halka lift
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = g.tint; ctx.fillRect(0, 0, W, H);
  ctx.restore();
  ctx.save();
  ctx.globalAlpha = 1 - g.land;
  ctx.fillStyle = g.ocean; ctx.fillRect(0, 0, W, H);
  ctx.restore();
  if (g.sepia > 0.01) {
    ctx.save(); ctx.globalAlpha = 0.55 * g.sepia; ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = '#e4cfa0'; ctx.fillRect(0, 0, W, H); ctx.restore();
  }
  if (A.geo) drawBorders(ctx, A.geo, cam, W, H, S, g);
}

/* ---------------- layers ---------------- */
function drawRegion(ctx: Ctx, l: Extract<Layer, { kind: 'region' }>, t: number, W: number, H: number, S: number, A: Assets, g: Grade) {
  if (!A.geo) return;
  const f = featOf(A.geo, l.geo.type, l.geo.name);
  if (!f) return;
  const cam = camAt(A.geo ? (currentPlan?.scenes[0]?.cam || []) : [], t);
  const v = { W, H };
  const { o, k } = appear(t, l, 0.7, 0.6);
  if (o <= 0) return;
  const col = l.color || g.accent;
  const sh = shiftFor(f, cam.lon);
  ctx.save();
  ctx.globalAlpha = o;
  ctx.beginPath();
  for (const poly of f.polys) for (const ring of poly) ringPath(ctx, ring, cam, v, sh);
  ctx.fillStyle = rgba(col, 0.2 * easeFn('out', k));
  ctx.fill('evenodd');
  // border: progressively draw hota hai (bade tukde ka)
  let best = f.polys[0], bestA = 0;
  for (const p of f.polys) { const r = p[0]; const w = r.length; if (w > bestA) { bestA = w; best = p; } }
  ctx.shadowColor = col; ctx.shadowBlur = 14 * S;
  ctx.strokeStyle = col; ctx.lineWidth = 2.6 * S; ctx.lineJoin = 'round';
  const prog = easeFn('inout', clamp((t - l.t0) / 1.3));
  ctx.beginPath();
  const len = ringPath(ctx, best[0], cam, v, sh);
  ctx.setLineDash([len * prog, len + 10]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  for (const p of f.polys) if (p !== best) ringPath(ctx, p[0], cam, v, sh);
  ctx.globalAlpha = o * prog; ctx.lineWidth = 1.8 * S; ctx.stroke();
  ctx.restore();
  if (l.label) {
    const c = project(cam, v, (f.main[0] + f.main[2]) / 2 + sh, (f.main[1] + f.main[3]) / 2);
    for (const q of currentPlan?.layers || []) {
      if (q.kind !== 'pin' || t < q.t0 || t > q.t1) continue;
      const pp = project(cam, v, q.lon, q.lat);
      if (Math.hypot(pp.x - c.x, pp.y - c.y) < 130 * S) { c.y = Math.max(60 * S, Math.min(pp.y, c.y) - 130 * S); break; }
    }
    const size = clamp(Math.min(W, H) * 0.045, 16 * S, 46 * S);
    ctx.save(); ctx.globalAlpha = o * easeFn('out', clamp((t - l.t0 - 0.35) / 0.5));
    text(ctx, l.label, clamp(c.x, 60 * S, W - 60 * S), clamp(c.y, 40 * S, H - 40 * S), { size, color: '#fff', align: 'center', spacing: size * 0.18, shadow: true, weight: 600, base: 'middle' });
    ctx.restore();
  }
}

function drawPin(ctx: Ctx, l: Extract<Layer, { kind: 'pin' }>, t: number, W: number, H: number, S: number, cam: any, g: Grade) {
  const { o, k } = appear(t, l, 0.4, 0.35);
  if (o <= 0) return;
  const p = project(cam, { W, H }, l.lon, l.lat);
  if (p.x < -50 || p.x > W + 50 || p.y < -50 || p.y > H + 50) return;
  const col = l.color || '#ffd23f';
  ctx.save(); ctx.globalAlpha = o;
  if (l.ring) for (let i = 0; i < 3; i++) {
    const ph = ((t - l.t0) * 0.7 + i / 3) % 1;
    ctx.strokeStyle = rgba(col, 0.75 * (1 - ph)); ctx.lineWidth = 2 * S;
    ctx.beginPath(); ctx.arc(p.x, p.y, (8 + ph * 34) * S, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 10 * S;
  ctx.beginPath(); ctx.arc(p.x, p.y, 5 * S * easeOutBack(k), 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;
  const size = 15 * S;
  const tw = measure(ctx, l.label, { size, spacing: size * 0.12, weight: 600 });
  const side = p.x + tw + 60 * S > W ? -1 : 1;
  const lx = p.x + side * 18 * S, ly = p.y - 16 * S;
  ctx.strokeStyle = rgba('#ffffff', 0.7); ctx.lineWidth = 1.2 * S;
  ctx.beginPath(); ctx.moveTo(p.x + side * 5 * S, p.y - 4 * S); ctx.lineTo(lx, ly + 4 * S); ctx.stroke();
  text(ctx, l.label, lx + (side > 0 ? 0 : -tw), ly, { size, color: '#fff', spacing: size * 0.12, weight: 600, shadow: true });
  if (l.sub) text(ctx, l.sub, lx + (side > 0 ? 0 : -tw), ly + size * 1.2, { size: size * 0.8, color: 'rgba(255,255,255,.7)', font: BODY, weight: 500 });
  ctx.restore();
  void g;
}

function drawRoute(ctx: Ctx, l: Extract<Layer, { kind: 'route' }>, t: number, W: number, H: number, S: number, cam: any, g: Grade) {
  const { o } = appear(t, l, 0.3, 0.6);
  if (o <= 0) return;
  const u = easeFn('inout', clamp((t - l.t0 - 0.35) / Math.max(1, l.t1 - l.t0 - 1.0)));
  const N = 90;
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i <= N; i++) {
    const gp = routePt(l.from, l.to, i / N);
    const lon = gp.lon + Math.round((cam.lon - gp.lon) / 360) * 360;
    pts.push(project(cam, { W, H }, lon, gp.lat));
  }
  ctx.save(); ctx.globalAlpha = o;
  ctx.lineCap = 'round';
  ctx.strokeStyle = l.color || '#ffd23f'; ctx.lineWidth = 3 * S; ctx.setLineDash([2 * S, 11 * S]);
  ctx.shadowColor = rgba(l.color || '#ffd23f', 0.8); ctx.shadowBlur = 8 * S;
  const upto = Math.max(1, Math.floor(u * N));
  ctx.beginPath(); pts.slice(0, upto + 1).forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
  ctx.setLineDash([]); ctx.shadowBlur = 0;
  const hd = pts[Math.min(N, upto)], pv = pts[Math.max(0, upto - 2)];
  const ang = Math.atan2(hd.y - pv.y, hd.x - pv.x);
  ctx.translate(hd.x, hd.y); ctx.rotate(ang);
  if (l.plane) { ctx.fillStyle = '#fff'; ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 10 * S; planePath(ctx, 22 * S); ctx.fill(); }
  else { ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(0, 0, 7 * S, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
  void g;
}

function drawDate(ctx: Ctx, l: Extract<Layer, { kind: 'date' }>, t: number, W: number, H: number, S: number, g: Grade) {
  const { o, a } = appear(t, l, 0.3, 0.3);
  if (o <= 0) return;
  const size = Math.min(W, H) * (W < H ? 0.07 : 0.062);
  const mx = Math.min(W, H) * 0.05;
  ctx.save(); ctx.globalAlpha = o;
  const y = mx + size * 0.9 + (1 - a) * 10 * S;
  text(ctx, l.text, W - mx, y, { size, align: 'right', color: g.sepia ? '#3a2a16' : 'rgba(255,255,255,.82)', spacing: size * 0.02, shadow: !g.sepia, weight: 700 });
  ctx.restore();
}

function drawPerson(ctx: Ctx, l: Extract<Layer, { kind: 'person' }>, t: number, W: number, H: number, S: number, A: Assets, g: Grade) {
  const { o, k } = appear(t, l, 0.5, 0.4);
  if (o <= 0) return;
  const r = Math.min(W, H) * (W < H ? 0.1 : 0.075);
  const px = (l.pos?.x ?? 0.66) * W, py = (l.pos?.y ?? 0.46) * H;
  const sc = easeOutBack(k);
  ctx.save(); ctx.globalAlpha = o; ctx.translate(px, py); ctx.scale(sc, sc);
  ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 18 * S;
  ctx.fillStyle = '#10151f'; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;
  const im = l.asset ? A.img(l.asset) : null;
  ctx.save(); ctx.beginPath(); ctx.arc(0, 0, r - 3 * S, 0, Math.PI * 2); ctx.clip();
  if (im) {
    const s = Math.max((r * 2) / im.width, (r * 2) / im.height);
    ctx.drawImage(im, -im.width * s / 2, -im.height * s / 2 + r * 0.08, im.width * s, im.height * s);
  } else {
    const gr = ctx.createLinearGradient(-r, -r, r, r); gr.addColorStop(0, '#34425c'); gr.addColorStop(1, '#171d2b');
    ctx.fillStyle = gr; ctx.fillRect(-r, -r, r * 2, r * 2);
    text(ctx, initials(l.name), 0, 0, { size: r * 0.85, align: 'center', base: 'middle', color: '#d8c27a', weight: 600 });
  }
  ctx.restore();
  ctx.strokeStyle = '#e2b54a'; ctx.lineWidth = 3.2 * S; ctx.shadowColor = 'rgba(226,181,74,.7)'; ctx.shadowBlur = 10 * S;
  ctx.beginPath(); ctx.arc(0, 0, r - 1.5 * S, 0, Math.PI * 2); ctx.stroke();
  ctx.shadowBlur = 0;
  const ns = r * 0.3;
  text(ctx, l.name.toUpperCase(), 0, r + ns * 1.8, { size: ns, align: 'center', spacing: ns * 0.14, weight: 600, color: '#fff', shadow: true });
  if (l.role) text(ctx, l.role.toUpperCase(), 0, r + ns * 3.0, { size: ns * 0.72, align: 'center', spacing: ns * 0.1, weight: 500, color: g.accent, shadow: true });
  ctx.restore();
}

function drawPhoto(ctx: Ctx, l: Extract<Layer, { kind: 'photo' }>, t: number, W: number, H: number, S: number, A: Assets) {
  const { o, k } = appear(t, l, 0.55, 0.4);
  if (o <= 0) return;
  const cw = Math.min(W, H) * (l.size ?? 0.34) * (W < H ? 1.5 : 1.55);
  const ch = cw * 0.76;
  const drop = 1 + (1 - easeOutBack(k)) * 0.14;
  ctx.save(); ctx.globalAlpha = o;
  ctx.translate(l.pos.x * W, l.pos.y * H); ctx.rotate(((l.tilt || 0) * Math.PI) / 180 + (1 - k) * 0.06); ctx.scale(drop, drop);
  ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 24 * S * k; ctx.shadowOffsetY = 8 * S;
  const pad = cw * 0.035, cap = cw * 0.14;
  ctx.fillStyle = '#f4f1e8'; ctx.fillRect(-cw / 2, -ch / 2, cw, ch + cap);
  ctx.shadowColor = 'transparent';
  const ix = -cw / 2 + pad, iy = -ch / 2 + pad, iw = cw - pad * 2, ih = ch - pad * 2;
  ctx.save(); ctx.beginPath(); ctx.rect(ix, iy, iw, ih); ctx.clip();
  const im = l.asset ? A.img(l.asset) : null;
  if (im) {
    const s = Math.max(iw / im.width, ih / im.height) * (1 + 0.04 * clamp((t - l.t0) / 5));
    ctx.drawImage(im, ix + iw / 2 - (im.width * s) / 2, iy + ih / 2 - (im.height * s) / 2, im.width * s, im.height * s);
  } else {
    const sky = ICON_SKY[(l.icon || '').toLowerCase()] || ['#2a3a55', '#162033'];
    const gr = ctx.createLinearGradient(0, iy, 0, iy + ih); gr.addColorStop(0, sky[0]); gr.addColorStop(1, sky[1]);
    ctx.fillStyle = gr; ctx.fillRect(ix, iy, iw, ih);
    drawIcon(ctx, l.icon, ix, iy, iw, ih);
  }
  ctx.restore();
  const cs = cap * 0.46;
  text(ctx, l.caption, 0, ch / 2 + cap * 0.62, { size: cs, align: 'center', color: '#1b1f27', spacing: cs * 0.12, weight: 700, base: 'middle' });
  if (!im && l.credit) text(ctx, l.credit, 0, ch / 2 + cap * 0.9, { size: cs * 0.45, align: 'center', color: '#667', font: BODY, weight: 500, base: 'middle' });
  if (l.tape !== false) {
    ctx.fillStyle = 'rgba(226,214,170,.82)'; ctx.save(); ctx.translate(0, -ch / 2); ctx.rotate(-0.05);
    ctx.fillRect(-cw * 0.09, -cw * 0.035, cw * 0.18, cw * 0.07); ctx.restore();
  }
  ctx.restore();
}

function drawQuote(ctx: Ctx, l: Extract<Layer, { kind: 'quote' }>, t: number, W: number, H: number, S: number) {
  const { o, k } = appear(t, l, 0.6, 0.45);
  if (o <= 0) return;
  const email = l.style === 'email';
  const short = l.text.length < 70;
  const size = Math.min(W, H) * (W < H ? 0.056 : short ? 0.06 : 0.047);
  const to = { size, font: SERIF, weight: 500 } as const;
  const maxW = Math.min(W * 0.84, Math.min(W, H) * (W < H ? 1.2 : 1.35));
  let lines = wrap(ctx, '“' + l.text + '”', maxW - size * 2.4, to);
  const widest = Math.max(...lines.map((ln) => measure(ctx, ln, to)));
  const cw = Math.max(Math.min(maxW, widest + size * 2.6), Math.min(W * 0.5, maxW));
  lines = wrap(ctx, '“' + l.text + '”', cw - size * 2.4, to);
  const lh = size * 1.32;
  const head = email ? size * 2.9 : size * 0.8;
  const foot = l.by ? size * 1.7 : size * 0.8;
  const ch = Math.max(head + lines.length * lh + foot + size * 0.6, size * 4.2);
  const cx = W / 2, cy = H * (W < H ? 0.5 : 0.52);
  const sc = lerp(0.94, 1, easeFn('out', k));
  ctx.save(); ctx.globalAlpha = o; ctx.translate(cx, cy + (1 - k) * 16 * S); ctx.scale(sc, sc);
  ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 36 * S; ctx.shadowOffsetY = 12 * S;
  ctx.fillStyle = email ? '#f6f6f3' : '#f1e8d2';
  rrect(ctx, -cw / 2, -ch / 2, cw, ch, email ? 10 * S : 4 * S); ctx.fill();
  ctx.shadowColor = 'transparent';
  let y = -ch / 2;
  if (email) {
    ctx.fillStyle = '#e6e6e2'; rrect(ctx, -cw / 2, y, cw, size * 0.9, 10 * S); ctx.fill();
    ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(-cw / 2 + size * (0.7 + i * 0.7), y + size * 0.45, size * 0.18, 0, Math.PI * 2); ctx.fill(); });
    text(ctx, l.source || 'QUOTED STATEMENT', 0, y + size * 0.6, { size: size * 0.34, align: 'center', color: '#777', font: BODY, weight: 600, spacing: size * 0.04 });
    y += size * 1.2;
    if (l.by) text(ctx, 'From:  ' + l.by, -cw / 2 + size * 1.1, y + size * 0.4, { size: size * 0.42, color: '#222', font: BODY, weight: 600 });
    y += size * 0.5;
    ctx.strokeStyle = '#ddd'; ctx.lineWidth = 1 * S; ctx.beginPath(); ctx.moveTo(-cw / 2 + size, y + size * 0.4); ctx.lineTo(cw / 2 - size, y + size * 0.4); ctx.stroke();
    y += size * 0.7;
  } else y += size * 0.5;
  // shabd bolne ke saath gehre hote jate hain
  let wi = 0;
  const bodyTop = email ? y : -ch / 2 + (ch - lines.length * lh - (l.by ? size * 0.9 : 0)) / 2 - size * 0.1;
  lines.forEach((ln, i) => {
    let x = -cw / 2 + size * 1.2;
    for (const w of ln.split(' ')) {
      const idx = Math.min(wi, (l.times?.length || 1) - 1);
      const said = l.times ? t >= (l.times[idx] ?? 0) - 0.02 : true;
      const wd = measure(ctx, w + ' ', to);
      text(ctx, w, x, bodyTop + size * 1.0 + i * lh, { ...to, color: said ? '#15181e' : '#8d929b' });
      x += wd; wi++;
    }
  });
  if (l.by && !email) text(ctx, '— ' + l.by.toUpperCase(), cw / 2 - size * 1.2, ch / 2 - size * 0.7, { size: size * 0.4, align: 'right', color: '#6a5a3a', font: HEAD, weight: 600, spacing: size * 0.08 });
  ctx.restore();
}

function drawStamp(ctx: Ctx, l: Extract<Layer, { kind: 'stamp' }>, t: number, W: number, H: number, S: number) {
  const { o, k } = appear(t, l, 0.28, 0.35);
  if (o <= 0) return;
  const col = { red: '#ff453a', blue: '#5aa9ff', gold: '#ffc83d', white: '#ffffff' }[l.color];
  const size = Math.min(W, H) * (W < H ? 0.06 : 0.052);
  const sp = size * 0.1;
  const tw = measure(ctx, l.text, { size, spacing: sp });
  const bw = tw + size * 1.2, bh = size * (l.sub ? 2.2 : 1.55);
  const sc = lerp(1.35, 1, easeFn('out', k));
  ctx.save(); ctx.globalAlpha = o; ctx.translate(l.pos.x * W, l.pos.y * H); ctx.rotate(((l.tilt || 0) * Math.PI) / 180); ctx.scale(sc, sc);
  ctx.fillStyle = rgba('#05080f', 0.55); rrect(ctx, -bw / 2, -bh / 2, bw, bh, 6 * S); ctx.fill();
  ctx.shadowColor = col; ctx.shadowBlur = 12 * S;
  ctx.strokeStyle = col; ctx.lineWidth = 3 * S; rrect(ctx, -bw / 2, -bh / 2, bw, bh, 6 * S); ctx.stroke();
  ctx.lineWidth = 1 * S; rrect(ctx, -bw / 2 + 6 * S, -bh / 2 + 6 * S, bw - 12 * S, bh - 12 * S, 3 * S); ctx.stroke();
  ctx.shadowBlur = 0;
  text(ctx, l.text, 0, l.sub ? -size * 0.1 : size * 0.38, { size, align: 'center', color: col, spacing: sp, weight: 700 });
  if (l.sub) text(ctx, l.sub, 0, size * 0.78, { size: size * 0.4, align: 'center', color: rgba(col, 0.85), font: BODY, weight: 600, spacing: sp * 0.7 });
  ctx.restore();
}

function drawGraph(ctx: Ctx, l: Extract<Layer, { kind: 'graph' }>, t: number, W: number, H: number, S: number, g: Grade) {
  const { o, k } = appear(t, l, 0.5, 0.45);
  if (o <= 0) return;
  const small = Math.min(W, H);
  const pw = W < H ? W * 0.86 : Math.min(W * 0.52, small * 1.15);
  const ph = W < H ? H * 0.34 : small * 0.52;
  const cx = W < H ? W / 2 : W * 0.56, cy = H * (W < H ? 0.55 : 0.54);
  const up = !l.negative;
  const col = l.negative ? '#ff4a3d' : '#35d07f';
  ctx.save(); ctx.globalAlpha = o; ctx.translate(cx, cy + (1 - k) * 18 * S);
  ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 26 * S;
  ctx.fillStyle = 'rgba(8,12,20,.82)'; rrect(ctx, -pw / 2, -ph / 2, pw, ph, 10 * S); ctx.fill();
  ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(255,255,255,.1)'; ctx.lineWidth = 1 * S; rrect(ctx, -pw / 2, -ph / 2, pw, ph, 10 * S); ctx.stroke();
  const pad = ph * 0.09;
  const fs = ph * 0.075;
  if (l.title) text(ctx, l.title, -pw / 2 + pad, -ph / 2 + pad + fs, { size: fs, color: 'rgba(255,255,255,.65)', spacing: fs * 0.18, weight: 600, font: HEAD });
  const money = (v: number) => (l.currency || '') + Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: v % 1 === 0 ? 0 : 2 });
  const scaleShort = ({ thousand: 'K', million: 'M', billion: 'B', trillion: 'T', lakh: ' lakh', crore: ' crore' } as Record<string, string>)[l.unit] ?? '';
  const unitTxt = l.unit === '%' ? '%' : scaleShort;
  if (l.style === 'counter') {
    const it = l.items[0];
    const cu = easeFn('out', clamp((t - it.t) / 1.4));
    const v = it.value * cu;
    const dec = it.value % 1 !== 0 ? Math.max(1, (String(it.value).split('.')[1] || '').length) : 0;
    const label = (l.sign || '') + (l.unit === '%' ? '' : l.currency || '') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + unitTxt;
    const big = ph * 0.34;
    const tw = measure(ctx, label, { size: big, weight: 700 });
    ctx.save(); ctx.shadowColor = rgba(col, 0.55); ctx.shadowBlur = 22 * S;
    text(ctx, label, 0, big * 0.36, { size: big, align: 'center', color: col, weight: 700 });
    ctx.restore();
    const arrow = up ? '▲' : '▼';
    text(ctx, arrow, -tw / 2 - big * 0.12, big * 0.3, { size: big * 0.34, align: 'right', color: col, font: BODY });
    if (l.text) text(ctx, l.text, 0, big * 0.36 + fs * 2.2, { size: fs * 1.15, align: 'center', color: 'rgba(255,255,255,.7)', spacing: fs * 0.22, weight: 600 });
  } else if (l.style === 'bars') {
    const items = l.items;
    const mx = Math.max(...items.map((i) => Math.abs(i.value)), 1e-9);
    const bx0 = -pw / 2 + pad * 2.2, bw = pw - pad * 4.4;
    const base = ph / 2 - pad * 2.2, top = -ph / 2 + pad * 2.6 + fs;
    ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 1 * S;
    for (let i = 0; i <= 3; i++) { const y = lerp(base, top, i / 3); ctx.beginPath(); ctx.moveTo(bx0, y); ctx.lineTo(bx0 + bw, y); ctx.stroke(); }
    const slot = bw / items.length, barW = Math.min(slot * 0.5, ph * 0.5);
    items.forEach((it, i) => {
      const u = easeFn('out', clamp((t - it.t) / 0.9));
      const h = (base - top) * (Math.abs(it.value) / mx) * u;
      const x = bx0 + slot * i + slot / 2 - barW / 2;
      const gr = ctx.createLinearGradient(0, base - h, 0, base); gr.addColorStop(0, rgba(i === items.length - 1 ? col : '#8aa4ff', 0.95)); gr.addColorStop(1, rgba(i === items.length - 1 ? col : '#8aa4ff', 0.45));
      ctx.fillStyle = gr; rrect(ctx, x, base - h, barW, Math.max(0, h), 4 * S); ctx.fill();
      if (u > 0.05) text(ctx, it.label, x + barW / 2, base - h - fs * 0.5, { size: fs * 1.5, align: 'center', weight: 700, color: '#fff', alpha: clamp(u * 1.4) });
    });
    if (items.length === 2 && t > items[1].t + 0.4 && items[0].value !== 0) {
      const pct = ((items[1].value - items[0].value) / Math.abs(items[0].value)) * 100;
      const a2 = easeFn('out', clamp((t - items[1].t - 0.4) / 0.6));
      text(ctx, (pct >= 0 ? '▲ +' : '▼ ') + Math.abs(pct).toFixed(Math.abs(pct) < 10 ? 1 : 0) + '%', pw / 2 - pad, -ph / 2 + pad + fs, { size: fs * 1.25, align: 'right', color: pct >= 0 ? '#35d07f' : '#ff4a3d', weight: 700, alpha: a2 });
    }
  } else {
    const items = l.items;
    const mx = Math.max(...items.map((i) => i.value), 1e-9);
    const x0 = -pw / 2 + pad * 2.4, x1 = pw / 2 - pad * 2.4, yb = ph / 2 - pad * 2.2, yt = -ph / 2 + pad * 2.8 + fs;
    ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 1 * S;
    for (let i = 0; i <= 3; i++) { const y = lerp(yb, yt, i / 3); ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke(); }
    const pts = items.map((it, i) => ({ x: lerp(x0, x1, items.length === 1 ? 0.5 : i / (items.length - 1)), y: lerp(yb, yt, it.value / (mx * 1.12)), it }));
    ctx.strokeStyle = g.accent; ctx.lineWidth = 3 * S; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.shadowColor = g.accent; ctx.shadowBlur = 10 * S;
    ctx.beginPath();
    let started = false;
    pts.forEach((p, i) => {
      const u = easeFn('out', clamp((t - p.it.t + 0.3) / 0.7));
      if (i === 0) { ctx.moveTo(p.x, p.y); started = true; return; }
      const q = pts[i - 1];
      ctx.lineTo(lerp(q.x, p.x, u), lerp(q.y, p.y, u));
    });
    if (started) ctx.stroke();
    ctx.shadowBlur = 0;
    pts.forEach((p) => {
      const u = easeFn('out', clamp((t - p.it.t) / 0.5));
      if (u <= 0) return;
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(p.x, p.y, 5 * S * u, 0, Math.PI * 2); ctx.fill();
      text(ctx, p.it.label, p.x, p.y - fs * 1.1, { size: fs * 1.3, align: 'center', weight: 700, alpha: u });
    });
  }
  void money;
  ctx.restore();
}

function drawKey(ctx: Ctx, l: Extract<Layer, { kind: 'key' }>, t: number, W: number, H: number, S: number) {
  const { o, k } = appear(t, l, 0.5, 0.4);
  if (o <= 0) return;
  const col = { white: '#fff', gold: '#ffd23f', red: '#ff4a3d', green: '#9be34a', orange: '#ff9f43' }[l.color || 'white'];
  const size = Math.min(W, H) * (l.size ?? (W < H ? 0.09 : 0.088));
  const px = (l.pos?.x ?? 0.5) * W, py = (l.pos?.y ?? 0.7) * H;
  const tw = measure(ctx, l.text, { size, spacing: size * 0.06 });
  ctx.save(); ctx.globalAlpha = o;
  ctx.beginPath(); ctx.rect(px - tw / 2 - 10, py - size * 1.1, (tw + 20) * easeFn('out', k), size * 1.6); ctx.clip();
  text(ctx, l.text, px, py, { size, align: 'center', color: col, spacing: size * 0.06, shadow: true, stroke: 'rgba(0,0,0,.35)', strokeW: size * 0.05 });
  ctx.restore();
  ctx.save(); ctx.globalAlpha = o; ctx.fillStyle = '#ff4a3d'; ctx.fillRect(px - tw / 2, py + size * 0.18, tw * easeFn('out', clamp((t - l.t0 - 0.15) / 0.5)), 4 * S); ctx.restore();
}

function drawList(ctx: Ctx, l: Extract<Layer, { kind: 'list' }>, t: number, W: number, H: number, S: number, g: Grade) {
  const { o } = appear(t, l, 0.2, 0.45);
  if (o <= 0) return;
  const size = Math.min(W, H) * (W < H ? 0.06 : 0.05);
  const maxW = W * 0.8;
  const gap = size * 0.9;
  // line-by-line layout
  const vis = l.items.filter((it) => t >= it.t - 0.02);
  const rows: typeof vis[] = [[]];
  let rw = 0;
  for (const it of vis) {
    const w = measure(ctx, it.text, { size, spacing: size * 0.08 }) + (it.icon ? size * 1.1 : 0);
    if (rw + w > maxW && rows[rows.length - 1].length) { rows.push([]); rw = 0; }
    rows[rows.length - 1].push(it); rw += w + gap;
  }
  const cy = (l.pos?.y ?? 0.22) * H;
  ctx.save(); ctx.globalAlpha = o;
  rows.forEach((row, ri) => {
    const widths = row.map((it) => measure(ctx, it.text, { size, spacing: size * 0.08 }) + (it.icon ? size * 1.1 : 0));
    const total = widths.reduce((a, b) => a + b, 0) + gap * (row.length - 1);
    let x = W / 2 - total / 2;
    row.forEach((it, i) => {
      const u = easeFn('out', clamp((t - it.t) / 0.3));
      const y = cy + ri * size * 1.5 + (1 - u) * 10 * S;
      ctx.save(); ctx.globalAlpha *= u;
      if (it.icon) { ctx.save(); ctx.translate(x, y - size * 0.8); drawIcon(ctx, it.icon, 0, 0, size * 1.0, size * 1.0); ctx.restore(); }
      text(ctx, it.text, x + (it.icon ? size * 1.1 : 0), y, { size, color: it.color, spacing: size * 0.08, shadow: true, weight: 700 });
      ctx.restore();
      x += widths[i] + gap;
    });
  });
  ctx.restore();
  void g;
}

function drawChapter(ctx: Ctx, l: Extract<Layer, { kind: 'chapter' }>, t: number, W: number, H: number, S: number) {
  const { o, k } = appear(t, l, 0.7, 0.6);
  if (o <= 0) return;
  ctx.save(); ctx.globalAlpha = o * 0.9; ctx.fillStyle = '#04060b'; ctx.fillRect(0, 0, W, H); ctx.restore();
  ctx.save(); ctx.globalAlpha = o;
  const size = Math.min(W, H) * (W < H ? 0.075 : 0.07);
  const lines = wrap(ctx, l.title, W * 0.82, { size, font: SERIF, weight: 700 });
  const cy = H / 2 - ((lines.length - 1) * size * 1.2) / 2;
  text(ctx, l.kicker || 'A PRESSURE MAP INVESTIGATION'.slice(0, 0) || '', W / 2, cy - size * 1.5, { size: size * 0.26, align: 'center', color: '#ff9f43', spacing: size * 0.22, weight: 600 });
  lines.forEach((ln, i) => text(ctx, ln, W / 2, cy + i * size * 1.2, { size, align: 'center', font: SERIF, weight: 700, color: '#fff', spacing: size * 0.02 * (1 - easeFn('out', k)) * 10 }));
  if (l.sub) text(ctx, l.sub.toUpperCase(), W / 2, cy + lines.length * size * 1.2 + size * 0.1, { size: size * 0.24, align: 'center', color: 'rgba(255,255,255,.65)', spacing: size * 0.16, weight: 500 });
  ctx.fillStyle = '#ff9f43'; const lw = W * 0.12 * easeFn('out', k); ctx.fillRect(W / 2 - lw / 2, cy - size * 1.05, lw, 3 * S);
  ctx.restore();
}

function drawTitle(ctx: Ctx, l: Extract<Layer, { kind: 'title' }>, t: number, W: number, H: number, S: number) {
  const { o, k } = appear(t, l, 0.9, 0.5);
  if (o <= 0) return;
  const size = Math.min(W, H) * (W < H ? 0.1 : 0.095);
  ctx.save(); ctx.globalAlpha = o;
  const sp = size * lerp(0.5, 0.06, easeFn('out', k));
  text(ctx, l.text.toUpperCase(), W / 2, H * 0.52, { size, align: 'center', spacing: sp, shadow: true, weight: 700 });
  if (l.sub) text(ctx, l.sub.toUpperCase(), W / 2, H * 0.52 + size * 0.9, { size: size * 0.32, align: 'center', color: 'rgba(255,255,255,.75)', spacing: size * 0.12, weight: 500 });
  ctx.restore();
  void S;
}

function drawHeadline(ctx: Ctx, l: Extract<Layer, { kind: 'headline' }>, t: number, W: number, H: number, S: number) {
  const { o, k } = appear(t, l, 0.4, 0.4);
  if (o <= 0) return;
  const col = { gold: '#ffc83d', white: '#fff', red: '#ff453a' }[l.color || 'gold'];
  const size = Math.min(W, H) * 0.085;
  const tw = measure(ctx, l.text, { size, spacing: size * 0.06 });
  ctx.save(); ctx.globalAlpha = o; ctx.translate(W * 0.36, H * 0.5); ctx.rotate(-0.03); ctx.scale(lerp(1.2, 1, easeFn('out', k)), lerp(1.2, 1, easeFn('out', k)));
  ctx.strokeStyle = col; ctx.lineWidth = 3 * S; ctx.fillStyle = 'rgba(6,8,12,.55)';
  rrect(ctx, -tw / 2 - size * 0.4, -size * 0.95, tw + size * 0.8, size * (l.sub ? 1.9 : 1.5), 6 * S); ctx.fill(); ctx.stroke();
  text(ctx, l.text, 0, 0, { size, align: 'center', color: col, spacing: size * 0.06 });
  if (l.sub) text(ctx, l.sub, 0, size * 0.55, { size: size * 0.26, align: 'center', color: col, spacing: size * 0.1, weight: 500 });
  ctx.restore();
}

function drawTimeline(ctx: Ctx, l: Extract<Layer, { kind: 'timeline' }>, t: number, W: number, H: number, S: number, g: Grade) {
  const { o } = appear(t, l, 0.4, 0.4);
  if (o <= 0) return;
  const y = H * 0.82, x0 = W * 0.12, x1 = W * 0.88;
  ctx.save(); ctx.globalAlpha = o;
  const done = l.items.filter((i) => t >= i.t).length;
  const prog = l.items.length > 1 ? Math.max(0, (done - 1 + easeFn('out', clamp((t - (l.items[Math.max(0, done - 1)]?.t || 0)) / 0.5))) / (l.items.length - 1)) : 1;
  ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 3 * S; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
  ctx.strokeStyle = g.accent; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(lerp(x0, x1, clamp(prog)), y); ctx.stroke();
  const size = Math.min(W, H) * 0.055;
  l.items.forEach((it, i) => {
    const x = lerp(x0, x1, l.items.length === 1 ? 0.5 : i / (l.items.length - 1));
    const u = easeFn('out', clamp((t - it.t) / 0.4));
    ctx.fillStyle = u > 0 ? g.accent : 'rgba(255,255,255,.4)'; ctx.beginPath(); ctx.arc(x, y, 7 * S * (0.6 + 0.4 * u), 0, Math.PI * 2); ctx.fill();
    text(ctx, it.text, x, y - size * 0.8 - (1 - u) * 8 * S, { size, align: 'center', weight: 700, alpha: u, shadow: true });
  });
  ctx.restore();
}

function drawFlagLayer(ctx: Ctx, l: Extract<Layer, { kind: 'flag' }>, t: number, W: number, H: number, S: number) {
  const { o, k } = appear(t, l, 0.6, 0.45);
  if (o <= 0) return;
  const fw = Math.min(W, H) * (W < H ? 0.8 : 0.62), fh = fw * 0.62;
  ctx.save(); ctx.globalAlpha = o; ctx.translate(W / 2, H * 0.5); ctx.scale(lerp(0.9, 1, easeFn('out', k)), lerp(0.9, 1, easeFn('out', k)));
  ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 30 * S; ctx.fillStyle = '#000'; ctx.fillRect(-fw / 2 - 2, -fh / 2 - 2, fw + 4, fh + 4);
  ctx.shadowBlur = 0;
  // halki lehar
  ctx.save(); ctx.beginPath(); ctx.rect(-fw / 2, -fh / 2, fw, fh); ctx.clip();
  const wob = Math.sin(t * 2.2) * 0.015;
  ctx.transform(1, wob, 0, 1, 0, 0);
  drawFlag(ctx, l.country, -fw / 2, -fh / 2, fw, fh);
  const gr = ctx.createLinearGradient(-fw / 2, 0, fw / 2, 0); gr.addColorStop(0, 'rgba(255,255,255,.12)'); gr.addColorStop(0.5, 'rgba(0,0,0,.12)'); gr.addColorStop(1, 'rgba(255,255,255,.1)');
  ctx.fillStyle = gr; ctx.fillRect(-fw / 2, -fh / 2, fw, fh);
  ctx.restore();
  if (l.caption) text(ctx, l.caption.toUpperCase(), 0, fh / 2 + Math.min(W, H) * 0.08, { size: Math.min(W, H) * 0.05, align: 'center', spacing: Math.min(W, H) * 0.01, shadow: true });
  ctx.restore();
}

function drawImageLayer(ctx: Ctx, l: Extract<Layer, { kind: 'image' }>, t: number, W: number, H: number, A: Assets) {
  const { o } = appear(t, l, 0.5, 0.5);
  const im = A.img(l.asset);
  if (o <= 0 || !im) return;
  const u = clamp((t - l.t0) / Math.max(0.1, l.t1 - l.t0));
  const base = l.fit === 'contain' ? Math.min(W / im.width, H / im.height) : Math.max(W / im.width, H / im.height);
  const z = { 'zoom-in': lerp(1.0, 1.12, u), 'zoom-out': lerp(1.12, 1.0, u), 'pan-left': 1.1, 'pan-right': 1.1, none: 1 }[l.motion];
  const s = base * z;
  const pan = l.motion === 'pan-left' ? lerp(0.03, -0.03, u) : l.motion === 'pan-right' ? lerp(-0.03, 0.03, u) : 0;
  ctx.save(); ctx.globalAlpha = o;
  ctx.drawImage(im, W / 2 - (im.width * s) / 2 + pan * W, H / 2 - (im.height * s) / 2, im.width * s, im.height * s);
  ctx.restore();
}

let blurC: any = null;
function drawClip(ctx: Ctx, l: Extract<Layer, { kind: 'clip' }>, t: number, W: number, H: number, A: Assets) {
  const f = A.videoFrame?.(l.asset, l.srcStart + (t - l.t0));
  if (!f) return;
  const fw = f.videoWidth || f.width, fh = f.videoHeight || f.height;
  if (!fw || !fh) return;
  if (l.crop === 'contain') {
    if (typeof document !== 'undefined') {
      if (!blurC) { blurC = document.createElement('canvas'); blurC.width = 48; blurC.height = 48; }
      const bx = blurC.getContext('2d');
      bx.drawImage(f, 0, 0, 48, 48 * (fh / fw) > 48 ? 48 : 48);
      ctx.save(); ctx.imageSmoothingEnabled = true; ctx.drawImage(blurC, 0, 0, 48, 48, 0, 0, W, H); ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(0, 0, W, H); ctx.restore();
    }
    const s = Math.min(W / fw, H / fh);
    ctx.drawImage(f, W / 2 - (fw * s) / 2, H / 2 - (fh * s) / 2, fw * s, fh * s);
    return;
  }
  const s = Math.max(W / fw, H / fh);
  const foc = l.focus ?? 0.5;
  ctx.drawImage(f, -(fw * s - W) * foc, -(fh * s - H) * 0.5, fw * s, fh * s);
}

function drawCaption(ctx: Ctx, plan: Plan, l: Extract<Layer, { kind: 'caption' }>, t: number, W: number, H: number, S: number) {
  const words = plan.words;
  if (!words.length) return;
  let i = words.findIndex((w) => t < w.end + 0.15);
  if (i < 0) i = words.length - 1;
  if (t < words[0].t - 0.1) return;
  let a = i, b = i;
  if (l.mode === 'words') { a = Math.floor(i / 3) * 3; b = Math.min(words.length - 1, a + 2); }
  else { while (a > 0 && !/[.!?]$/.test(words[a - 1].w)) a--; b = a; while (b < words.length - 1 && !/[.!?]$/.test(words[b].w)) b++; if (b - a > 14) { a = Math.max(a, i - 6); b = Math.min(b, a + 12); } }
  const size = Math.min(W, H) * (l.mode === 'words' ? (W < H ? 0.085 : 0.075) : (W < H ? 0.05 : 0.042));
  const y = H * (W < H ? 0.72 : 0.86);
  const seg = words.slice(a, b + 1);
  const fnt = { size, weight: 700, font: l.mode === 'words' ? HEAD : BODY, spacing: l.mode === 'words' ? size * 0.03 : 0 } as const;
  const ws = seg.map((w) => measure(ctx, w.w.toUpperCase() === w.w ? w.w : (l.mode === 'words' ? w.w.toUpperCase() : w.w), fnt) + size * 0.3);
  const total = ws.reduce((x, y2) => x + y2, 0);
  let x = W / 2 - total / 2;
  ctx.save();
  if (l.mode === 'phrase') { ctx.fillStyle = 'rgba(0,0,0,.45)'; rrect(ctx, W / 2 - total / 2 - size * 0.5, y - size * 1.05, total + size, size * 1.5, 8 * S); ctx.fill(); }
  seg.forEach((w, k) => {
    const cur = t >= w.t - 0.02 && t < w.end + 0.12;
    const s = l.mode === 'words' ? w.w.toUpperCase() : w.w;
    text(ctx, s, x, y, { ...fnt, color: cur ? '#ffd23f' : '#fff', stroke: 'rgba(0,0,0,.85)', strokeW: size * 0.16, shadow: true });
    x += ws[k];
  });
  ctx.restore();
}

/* ---------------- main ---------------- */
let currentPlan: Plan | null = null;
export function renderFrame(ctx: Ctx, plan: Plan, t: number, W: number, H: number, A: Assets, frameNo = 0) {
  currentPlan = plan;
  const S = (W >= H ? H : W) / 720;
  const g = gradeAt(plan, t);
  const cam = camAt(plan.scenes[0]?.cam || [], t);
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  drawBackground(ctx, plan, t, W, H, S, A, g);

  const live = plan.layers.filter((l) => t >= l.t0 - 0.01 && t <= l.t1 + 0.01);
  const order: Layer['kind'][] = ['image', 'clip', 'region', 'route', 'pin', 'timeline', 'flag', 'photo', 'person', 'graph', 'quote', 'list', 'stamp', 'headline', 'key', 'title', 'date', 'chapter', 'caption'];
  for (const kind of order) {
    for (const l of live) {
      if (l.kind !== kind) continue;
      switch (l.kind) {
        case 'image': drawImageLayer(ctx, l, t, W, H, A); break;
        case 'clip': drawClip(ctx, l, t, W, H, A); break;
        case 'region': drawRegion(ctx, l, t, W, H, S, A, g); break;
        case 'route': drawRoute(ctx, l, t, W, H, S, cam, g); break;
        case 'pin': drawPin(ctx, l, t, W, H, S, cam, g); break;
        case 'timeline': drawTimeline(ctx, l, t, W, H, S, g); break;
        case 'flag': drawFlagLayer(ctx, l, t, W, H, S); break;
        case 'photo': drawPhoto(ctx, l, t, W, H, S, A); break;
        case 'person': drawPerson(ctx, l, t, W, H, S, A, g); break;
        case 'graph': drawGraph(ctx, l, t, W, H, S, g); break;
        case 'quote': drawQuote(ctx, l, t, W, H, S); break;
        case 'list': drawList(ctx, l, t, W, H, S, g); break;
        case 'stamp': drawStamp(ctx, l, t, W, H, S); break;
        case 'headline': drawHeadline(ctx, l, t, W, H, S); break;
        case 'key': drawKey(ctx, l, t, W, H, S); break;
        case 'title': drawTitle(ctx, l, t, W, H, S); break;
        case 'date': drawDate(ctx, l, t, W, H, S, g); break;
        case 'chapter': drawChapter(ctx, l, t, W, H, S); break;
        case 'caption': drawCaption(ctx, plan, l, t, W, H, S); break;
      }
    }
  }
  // vignette + grain
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, `rgba(0,0,0,${g.vig})`);
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  if (A.grain) {
    ctx.save(); ctx.globalAlpha = 0.07; ctx.globalCompositeOperation = g.sepia ? 'multiply' : 'overlay';
    const ox = (frameNo * 37) % 128, oy = (frameNo * 53) % 128;
    for (let x = -ox; x < W; x += 256) for (let y = -oy; y < H; y += 256) ctx.drawImage(A.grain, x, y);
    ctx.restore();
  }
  ctx.restore();
}

export function makeGrain(make: (w: number, h: number) => any): any {
  const c = make(256, 256);
  const x = c.getContext('2d');
  const d = x.createImageData(256, 256);
  let s = 12345;
  for (let i = 0; i < d.data.length; i += 4) { s = (s * 1664525 + 1013904223) >>> 0; const v = (s >>> 24) & 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
  x.putImageData(d, 0, 0);
  return c;
}
