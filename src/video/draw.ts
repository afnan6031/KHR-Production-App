/** v24: chhote drawing helpers (text, rounded rect, wrap) — browser aur Node (test) dono mein chalte hain */
import { clamp } from './math';

export type Ctx = CanvasRenderingContext2D;
export const HEAD = '"Oswald","Arial Narrow","Liberation Sans Narrow",Impact,sans-serif';
export const SERIF = '"Playfair Display","Georgia","Liberation Serif",serif';
export const BODY = '"Figtree","Segoe UI","Liberation Sans",Arial,sans-serif';

export interface TxtOpt { font?: string; size: number; weight?: number | string; color?: string; align?: CanvasTextAlign; base?: CanvasTextBaseline; spacing?: number; alpha?: number; shadow?: boolean; stroke?: string; strokeW?: number; italic?: boolean }

export function setFont(ctx: Ctx, o: TxtOpt) {
  ctx.font = `${o.italic ? 'italic ' : ''}${o.weight ?? 700} ${Math.max(1, Math.round(o.size * 10) / 10)}px ${o.font ?? HEAD}`;
}
export function measure(ctx: Ctx, s: string, o: TxtOpt): number {
  setFont(ctx, o);
  const sp = o.spacing || 0;
  return sp ? ctx.measureText(s).width + sp * Math.max(0, s.length - 1) : ctx.measureText(s).width;
}
export function text(ctx: Ctx, s: string, x: number, y: number, o: TxtOpt) {
  ctx.save();
  setFont(ctx, o);
  ctx.textBaseline = o.base ?? 'alphabetic';
  ctx.globalAlpha *= o.alpha ?? 1;
  if (o.shadow) { ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = o.size * 0.25; ctx.shadowOffsetY = o.size * 0.06; }
  const sp = o.spacing || 0;
  const w = measure(ctx, s, o);
  let sx = x;
  if ((o.align ?? 'left') === 'center') sx = x - w / 2; else if (o.align === 'right') sx = x - w;
  ctx.textAlign = 'left';
  ctx.fillStyle = o.color ?? '#fff';
  const draw = (str: string, px: number) => { if (o.stroke) { ctx.lineJoin = 'round'; ctx.strokeStyle = o.stroke; ctx.lineWidth = o.strokeW ?? o.size * 0.12; ctx.strokeText(str, px, y); } ctx.fillText(str, px, y); };
  if (!sp) draw(s, sx);
  else { let px = sx; for (const ch of s) { draw(ch, px); px += ctx.measureText(ch).width + sp; } }
  ctx.restore();
  return w;
}
export function rrect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y); ctx.lineTo(x + w - rr, y); ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr); ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h); ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr); ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}
export function wrap(ctx: Ctx, s: string, maxW: number, o: TxtOpt): string[] {
  const words = s.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (measure(ctx, t, o) <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}
export const rgba = (hex: string, a: number) => {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return hex;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${clamp(a)})`;
};
export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0]!.toUpperCase()).join('') || '?';
}
