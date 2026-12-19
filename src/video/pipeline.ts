/** v24: Poora silsila — script → awaaz → lafz-timing → plan; voice-file → (transcript) → timing → plan; images → plan */
import { askGemini, audioPart, generateSpeech, MAX_CHARS } from '../lib/gemini';
import { alignWords, estimateWords } from './align';
import { bufferToWav } from './audio';
import { tokenizeOffsets } from './entities';
import { loadGeo } from './geo';
import { buildPlan } from './plan';
import { parseScript, type ParsedScript } from './script';
import type { Layer, Plan, PlanOptions, Review, Word } from './types';

export const AC = () => new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();

export async function decodeBlob(b: Blob): Promise<AudioBuffer> {
  const ctx = AC();
  try { return await ctx.decodeAudioData(await b.arrayBuffer()); } finally { void ctx.close(); }
}
export function mono(ab: AudioBuffer): Float32Array {
  if (ab.numberOfChannels === 1) return ab.getChannelData(0);
  const a = ab.getChannelData(0), b = ab.getChannelData(1), o = new Float32Array(ab.length);
  for (let i = 0; i < o.length; i++) o[i] = (a[i] + b[i]) / 2;
  return o;
}
export function concat(parts: AudioBuffer[], gap = 0.12): AudioBuffer {
  const sr = parts[0].sampleRate, ch = Math.max(...parts.map((p) => p.numberOfChannels));
  const len = parts.reduce((a, p) => a + p.length, 0) + Math.round(gap * sr) * (parts.length - 1);
  const ctx = new OfflineAudioContext(ch, Math.max(1, len), sr);
  const out = ctx.createBuffer(ch, len, sr);
  let o = 0;
  for (const p of parts) { for (let c = 0; c < ch; c++) out.getChannelData(c).set(p.getChannelData(Math.min(c, p.numberOfChannels - 1)), o); o += p.length + Math.round(gap * sr); }
  return out;
}
/** audio ke tukde (start..end seconds) */
export function sliceBuffer(ab: AudioBuffer, a: number, b: number): AudioBuffer {
  const sr = ab.sampleRate, s = Math.max(0, Math.floor(a * sr)), e = Math.min(ab.length, Math.ceil(b * sr));
  const ctx = new OfflineAudioContext(ab.numberOfChannels, Math.max(1, e - s), sr);
  const out = ctx.createBuffer(ab.numberOfChannels, Math.max(1, e - s), sr);
  for (let c = 0; c < ab.numberOfChannels; c++) out.getChannelData(c).set(ab.getChannelData(c).subarray(s, e));
  return out;
}

export interface Progress { (stage: string, pct: number): void }

/** narration ko ≤ MAX_CHARS ke hisson mein jumle ki hadd par todna */
export function chunkNarration(text: string, max = MAX_CHARS - 200): string[] {
  const out: string[] = [];
  let cur = '';
  for (const s of text.replace(/\n+/g, ' \n ').split(/(?<=[.!?])\s+/)) {
    if ((cur + ' ' + s).length > max && cur) { out.push(cur.trim()); cur = s; } else cur += ' ' + s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export async function speak(narration: string, o: { voice: string; style: string; model: string; signal?: AbortSignal; onProgress?: Progress }): Promise<{ buffer: AudioBuffer; blob: Blob }> {
  const parts = chunkNarration(narration.replace(/\n+/g, ' '));
  const bufs: AudioBuffer[] = [];
  for (let i = 0; i < parts.length; i++) {
    o.onProgress?.(`Awaaz ban rahi hai (${i + 1}/${parts.length})`, (i / parts.length) * 0.5);
    const { blob } = await generateSpeech({ text: parts[i], voice: o.voice, style: o.style, model: o.model, signal: o.signal });
    bufs.push(await decodeBlob(blob));
  }
  const buffer = bufs.length === 1 ? bufs[0] : concat(bufs, 0.2);
  return { buffer, blob: bufferToWav(buffer) };
}

/** audio + narration → timed words (w = display text jis mein punctuation ho) */
export function timeWords(ab: AudioBuffer | null, narration: string): { words: Word[]; review: Review[]; duration: number } {
  const toks = tokenizeOffsets(narration);
  if (!ab) { const w = estimateWords(toks.map((t) => t.w), toks.length / 2.6 + 1, 0.3); return { words: w.map((x, i) => ({ ...x, w: toks[i].raw })), review: [{ level: 'info', msg: 'Awaaz nahi — lafzon ka waqt andaza hai (2.6 lafz/sec).' }], duration: w[w.length - 1]?.end + 1 || 3 }; }
  const r = alignWords(mono(ab), ab.sampleRate, toks.map((t) => t.w), toks.map((t) => t.raw));
  const words = r.words.map((x, i) => ({ ...x, w: toks[i].raw }));
  const review = [...r.review];
  if (r.silentTail > 2.5) review.push({ level: 'warn', msg: `Awaaz ke aakhir mein ${r.silentTail.toFixed(1)} second khamoshi hai (awaaz jaldi khatam ho gayi). Video ko chhota karein ya awaaz/script badlein.` });
  return { words, review, duration: ab.duration };
}

export async function planFromScript(raw: string, voice: AudioBuffer | null, options: PlanOptions, extra: { title?: string; portraits?: Record<string, string>; photos?: Record<string, string>; mode?: Plan['mode'] } = {}): Promise<{ plan: Plan; script: ParsedScript }> {
  const script = parseScript(raw);
  if (script.spec.aspect === '9:16' && options.aspect === '16:9') script.review.push({ level: 'info', msg: 'Script mein vertical (9:16) likha hai — upar "Aspect" mein 9:16 chunein.' });
  const t = timeWords(voice, script.narration);
  const geo = await loadGeo();
  const plan = buildPlan({ script, geo, words: t.words, duration: t.duration, options, title: extra.title, mode: extra.mode, portraits: extra.portraits, photos: extra.photos });
  plan.review.unshift(...t.review);
  return { plan, script };
}

/** audio file → text (Gemini). Lambi audio 4-minute ke tukdon mein */
export async function transcribe(ab: AudioBuffer, onP?: Progress, signal?: AbortSignal): Promise<string> {
  const seg = 240, n = Math.ceil(ab.duration / seg);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    onP?.(`Awaaz ko text mein badla ja raha hai (${i + 1}/${n})`, i / n);
    const part = sliceBuffer(ab, i * seg, Math.min(ab.duration, (i + 1) * seg));
    const down = await resample16(part);
    const txt = await askGemini([
      { text: 'Transcribe this audio exactly as spoken, as plain text only. Keep numbers, names and punctuation correct. No timestamps, no speaker labels, no commentary. If there is no speech, reply with an empty string.' },
      await audioPart(bufferToWav(down))
    ], { temperature: 0, signal });
    out.push(txt.replace(/^```\w*\n?|```$/g, '').trim());
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}
async function resample16(ab: AudioBuffer): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(1, Math.max(1, Math.ceil(ab.duration * 16000)), 16000);
  const s = ctx.createBufferSource(); s.buffer = ab; s.connect(ctx.destination); s.start();
  return ctx.startRendering();
}

/** Image to Video: tasveerein jumlon par taqseem; overlays (date, graph, quote…) upar */
export function imagePlan(base: Plan, imgs: { id: string; name: string }[], perImage = 4.2): Plan {
  const keep = new Set<Layer['kind']>(['date', 'graph', 'quote', 'stamp', 'key', 'list', 'person', 'chapter', 'caption', 'timeline']);
  const layers = base.layers.filter((l) => keep.has(l.kind));
  const words = base.words;
  const sents: { a: number; b: number }[] = [];
  let a = 0;
  words.forEach((w, i) => { if (/[.!?]$/.test(w.w) || i === words.length - 1) { sents.push({ a, b: i }); a = i + 1; } });
  const motions: Extract<Layer, { kind: 'image' }>['motion'][] = ['zoom-in', 'pan-left', 'zoom-out', 'pan-right'];
  const M = imgs.length;
  let dur = base.duration;
  if (!words.length) dur = Math.max(3, M * perImage);
  const edges: number[] = [0];
  if (words.length && sents.length) {
    for (let i = 1; i < M; i++) { const si = Math.min(sents.length - 1, Math.round((i * sents.length) / M)); edges.push(si >= sents.length ? dur : Math.max(edges[edges.length - 1] + 1, words[sents[si].a]?.t ?? dur) - 0.15); }
  } else for (let i = 1; i < M; i++) edges.push(i * (dur / M));
  edges.push(dur);
  imgs.forEach((im, i) => layers.unshift({ kind: 'image', id: 'im' + i, t0: edges[i], t1: edges[i + 1] + (i < M - 1 ? 0.35 : 0), asset: im.id, fit: 'cover', motion: motions[i % motions.length] }));
  const assets = { ...base.assets };
  imgs.forEach((im) => { assets[im.id] = { name: im.name, kind: 'image' }; });
  return { ...base, mode: 'image', duration: dur, layers, assets, scenes: base.scenes.map((s) => ({ ...s, bg: 'dark' as const })) };
}
