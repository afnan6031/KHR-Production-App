/**
 * v24: Long video → Shorts.
 * 1) video ki awaaz → text (Gemini) → lafz-timing (apna aligner)
 * 2) behtareen hisse chunna (Gemini; key na ho to awaaz/raftar ke andaze se)
 * 3) har short ka plan: 9:16, video + lafz-wise captions + (graph / stamp / key phrase / tareekh) jahan script mein ho
 */
import { askGemini, GEMINI_KEY } from '../lib/gemini';
import { alignWords } from './align';
import { tokenizeOffsets } from './entities';
import { loadGeo } from './geo';
import { decodeBlob, mono, sliceBuffer, transcribe, type Progress } from './pipeline';
import { buildPlan } from './plan';
import type { ParsedScript } from './script';
import type { Layer, Plan, PlanOptions, Word } from './types';

export interface Sent { a: number; b: number; t0: number; t1: number; text: string }
export interface LongVideo { name: string; url: string; el: HTMLVideoElement; ab: AudioBuffer; words: Word[]; sents: Sent[]; duration: number; text: string; review: string[] }
export interface Highlight { from: number; to: number; t0: number; t1: number; title: string; why: string; score: number }

const MAX_MIN = 120;

export async function loadLong(file: File, onP: Progress, signal?: AbortSignal, transcript?: string): Promise<LongVideo> {
  if (!/^video\//.test(file.type) && !/\.(mp4|mov|mkv|webm|m4v)$/i.test(file.name)) throw new Error('Video file chunein (mp4 / mov / webm).');
  if (file.size > 2.2 * 1024 * 1024 * 1024) throw new Error('Video 2 GB se bari hai — pehle chhota (compress) kar lein.');
  onP('Video khul rahi hai', 0.02);
  const url = URL.createObjectURL(file);
  const el = document.createElement('video');
  el.src = url; el.muted = true; el.preload = 'auto'; el.playsInline = true;
  await new Promise<void>((res, rej) => { el.onloadedmetadata = () => res(); el.onerror = () => rej(new Error('Ye video is app mein khul nahi rahi (codec?). mp4/H.264 try karein.')); });
  if (el.duration > MAX_MIN * 60) throw new Error(`Video ${MAX_MIN} minute se lambi hai.`);
  onP('Awaaz nikali ja rahi hai', 0.05);
  const ab = await decodeBlob(file).catch(() => { throw new Error('Video ki awaaz decode nahi ho saki (ya memory kam hai). Chhoti video try karein.'); });
  const text = transcript || (await transcribe(ab, (s, p) => onP(s, 0.08 + p * 0.55), signal));
  if (!text) throw new Error('Video mein bolne wali awaaz nahi mili.');
  onP('Lafzon ka waqt nikala ja raha hai', 0.7);
  await new Promise((r) => setTimeout(r, 30));
  const toks = tokenizeOffsets(text);
  const al = alignWords(mono(ab), ab.sampleRate, toks.map((t) => t.w), toks.map((t) => t.raw));
  const words = al.words.map((w, i) => ({ ...w, w: toks[i].raw }));
  const sents: Sent[] = [];
  let a = 0;
  words.forEach((w, i) => { if (/[.!?]$/.test(w.w) || i === words.length - 1) { if (i >= a) sents.push({ a, b: i, t0: words[a].t, t1: w.end, text: words.slice(a, i + 1).map((x) => x.w).join(' ') }); a = i + 1; } });
  // bahut lambe jumle (punctuation na ho) 18 lafz par tod do
  const fixed: Sent[] = [];
  for (const s of sents) {
    if (s.b - s.a <= 22) { fixed.push(s); continue; }
    for (let x = s.a; x <= s.b; x += 16) { const y = Math.min(s.b, x + 15); fixed.push({ a: x, b: y, t0: words[x].t, t1: words[y].end, text: words.slice(x, y + 1).map((q) => q.w).join(' ') }); }
  }
  onP('Tayyar', 1);
  return { name: file.name, url, el, ab, words, sents: fixed, duration: ab.duration, text, review: al.review.map((r) => r.msg) };
}

/** behtareen hisse */
export async function pickHighlights(lv: LongVideo, o: { count: number; min: number; max: number }, onP: Progress, signal?: AbortSignal): Promise<Highlight[]> {
  const S = lv.sents;
  const span = (from: number, to: number) => lv.words[S[to].b].end - lv.words[S[from].a].t;
  const clampRange = (from: number, to: number) => { // max lambai se zyada na ho
    while (to > from && span(from, to) > o.max) to--;
    return { from, to };
  };
  let cands: Highlight[] = [];
  if (GEMINI_KEY) {
    const win = 380;
    for (let w0 = 0, k = 0; w0 < S.length; w0 += win - 40, k++) {
      onP('Behtareen hisse chune ja rahe hain', 0.1 + Math.min(0.8, k / Math.max(1, S.length / win)) * 0.8);
      const part = S.slice(w0, w0 + win);
      const listing = part.map((s, i) => `${w0 + i} [${(s.t1 - s.t0).toFixed(0)}s] ${s.text.slice(0, 140)}`).join('\n');
      const prompt = `You are a short-form video editor. Below is a numbered transcript (sentence index, duration, text). Choose up to ${o.count} of the BEST self-contained moments for YouTube Shorts / Reels: a strong hook in the first sentence, a clear point, a natural ending. Each moment must be a contiguous range of sentence indices whose total spoken duration is between ${o.min} and ${o.max} seconds. Do not overlap ranges. Return ONLY JSON: [{"from":<first index>,"to":<last index>,"title":"<max 8 words>","why":"<max 14 words>","score":<1-10>}].\n\n${listing}`;
      try {
        const txt = await askGemini([{ text: prompt }], { temperature: 0.3, json: true, signal });
        const m = /\[[\s\S]*\]/.exec(txt);
        const arr = JSON.parse(m ? m[0] : '[]') as { from: number; to: number; title?: string; why?: string; score?: number }[];
        for (const r of arr) {
          if (!Number.isInteger(r.from) || !Number.isInteger(r.to) || r.from < 0 || r.to >= S.length || r.to < r.from) continue;
          const c = clampRange(r.from, r.to);
          const d = span(c.from, c.to);
          if (d < o.min * 0.7) continue;
          cands.push({ ...c, t0: lv.words[S[c.from].a].t, t1: lv.words[S[c.to].b].end, title: String(r.title || 'Short').slice(0, 70), why: String(r.why || '').slice(0, 100), score: Number(r.score) || 5 });
        }
      } catch (e) { if ((e as Error).name === 'AbortError') throw e; /* is hisse ko chhor do */ }
    }
  }
  if (!cands.length) {
    // andaza: lafz/sec zyada, sawal / raqam / "?" waale hisse
    for (let i = 0; i < S.length; i++) {
      let j = i;
      while (j + 1 < S.length && span(i, j + 1) <= o.max) j++;
      if (span(i, j) < o.min) continue;
      const txt = S.slice(i, j + 1).map((s) => s.text).join(' ');
      const dens = (j - i + 1) ? (lv.words[S[j].b].i - lv.words[S[i].a].i + 1) / span(i, j) : 0;
      const sc = Math.min(10, dens * 1.4 + (txt.match(/\d/g) || []).length * 0.05 + (txt.match(/\?/g) || []).length * 0.6 + (/^(?:what|why|how|here|this|the secret|nobody)/i.test(S[i].text) ? 1.5 : 0));
      cands.push({ from: i, to: j, t0: lv.words[S[i].a].t, t1: lv.words[S[j].b].end, title: S[i].text.slice(0, 60), why: 'Awaaz ki raftar / sawal / raqam ke andaze se', score: sc });
      i = Math.max(i, j - Math.floor((j - i) / 3));
    }
  }
  cands.sort((x, y) => y.score - x.score);
  const chosen: Highlight[] = [];
  for (const c of cands) { if (chosen.length >= o.count) break; if (chosen.every((x) => c.to < x.from || c.from > x.to)) chosen.push(c); }
  chosen.sort((x, y) => x.t0 - y.t0);
  cands = [];
  return chosen;
}

const KEEP = new Set<Layer['kind']>(['date', 'graph', 'stamp', 'key', 'list', 'caption']);
export async function buildShortPlan(lv: LongVideo, h: Highlight, options: PlanOptions, focus = 0.5, fit: 'fill' | 'fit' = 'fill'): Promise<{ plan: Plan; audio: AudioBuffer }> {
  const t0 = Math.max(0, h.t0 - 0.2), t1 = Math.min(lv.duration, h.t1 + 0.35);
  const ws = lv.words.filter((w) => w.t >= t0 - 0.01 && w.end <= t1 + 0.4);
  const base = ws[0]?.i ?? 0;
  const words: Word[] = ws.map((w, k) => ({ i: k, w: w.w, t: w.t - t0, end: w.end - t0 }));
  const narration = words.map((w) => w.w).join(' ');
  const script: ParsedScript = { narration, chapters: [], directions: [], scenes: [], targetSeconds: 0, spec: {}, review: [] };
  const geo = await loadGeo();
  const plan = buildPlan({ script, geo, words, duration: t1 - t0, options: { ...options, captions: options.captions === 'off' ? 'words' : options.captions }, title: h.title, mode: 'shorts' });
  void base;
  const layers = plan.layers.filter((l) => KEEP.has(l.kind));
  layers.unshift({ kind: 'clip', id: 'clip1', t0: 0, t1: plan.duration, asset: 'long', srcStart: t0, crop: fit === 'fill' ? 'cover' : 'contain', focus });
  const scenes = plan.scenes.map((s) => ({ ...s, bg: 'dark' as const, palette: 'night' as const }));
  return { plan: { ...plan, layers, scenes, review: plan.review.filter((r) => !/tasveer|illustration|portrait|nameplate/i.test(r.msg)), assets: { long: { name: lv.name, kind: 'video' } } }, audio: sliceBuffer(lv.ab, t0, t1) };
}
