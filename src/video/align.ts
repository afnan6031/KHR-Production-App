/**
 * v24: Awaaz + text → har lafz ka waqt (word timing).
 * Gemini ki awaaz mein word-timestamps nahi aate, isliye yahan awaaz ki "taqat" (energy) dekh kar khamoshiyan dhoondhi jati hain
 * aur unhein script ke comma / full-stop se milaya jata hai; baqi lafz syllables ke hisaab se barabar baante jate hain.
 * Ye andaza hai (aam taur par ±0.1–0.2 sec). Bohat shor ya music wali imported audio mein kam sahi hoga — review mein warning aati hai.
 */
import type { Review, Word } from './types';

const VOWELS = /[aeiouy]+/gi;
export function syllables(w: string): number {
  const digits = w.replace(/[^\d]/g, '');
  if (digits.length >= 3 && digits.length === w.replace(/[^\p{L}\p{N}]/gu, '').length) {
    // saal jaise 2020 → "twenty twenty" (4); 148 → "one forty eight" (4); lambi raqam
    return /^(1[5-9]|20)\d\d$/.test(digits) ? 4 : Math.min(8, 1 + digits.length * 1.1);
  }
  if (digits.length) return Math.max(1, digits.length === 1 ? 1.2 : digits.length * 1.0);
  const letters = w.toLowerCase().replace(/[^a-z]/g, '');
  if (!letters) return 1;
  let n = (letters.match(VOWELS) || []).length;
  if (/e$/.test(letters) && n > 1 && !/(le|ee|ie)$/.test(letters)) n--;
  if (/(ed|es)$/.test(letters) && n > 1 && !/[td]ed$|[sxz]es$/.test(letters)) n--;
  return Math.max(1, n) + (/[$%]/.test(w) ? 1.5 : 0);
}
const weightOf = (w: string) => syllables(w) + 0.12 * w.replace(/[^\p{L}\p{N}]/gu, '').length;
const pauseOf = (raw: string): number => (/[.!?…]["”’')\]]*$/.test(raw) ? 1.6 : /[,;:—–]["”’')\]]*$/.test(raw) ? 0.7 : 0);

/** audio ke baghair andaza (preview / silent) */
export function estimateWords(tokens: string[], duration: number, start = 0): Word[] {
  const w = tokens.map(weightOf);
  const p = tokens.map(pauseOf);
  const total = w.reduce((a, b) => a + b, 0) + p.reduce((a, b) => a + b, 0);
  const unit = total > 0 ? (duration - start) / total : 0;
  let t = start;
  return tokens.map((tk, i) => {
    const a = t;
    const e = t + w[i] * unit;
    t = e + p[i] * unit;
    return { i, w: tk, t: a, end: e };
  });
}

export interface AlignResult { words: Word[]; speechStart: number; speechEnd: number; matched: number; gaps: number; review: Review[]; silentTail: number }

function frames(x: Float32Array, sr: number) {
  const hop = Math.round(sr * 0.01);
  const win = Math.round(sr * 0.025);
  const n = Math.max(0, Math.floor((x.length - win) / hop));
  const db = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    let s = 0;
    const o = f * hop;
    for (let i = 0; i < win; i += 2) { const v = x[o + i]; s += v * v; }
    db[f] = 10 * Math.log10(s / (win / 2) + 1e-10);
  }
  // halka smoothing
  const sm = new Float32Array(n);
  for (let f = 0; f < n; f++) sm[f] = ((db[Math.max(0, f - 1)] + db[f] + db[Math.min(n - 1, f + 1)]) / 3);
  return { db: sm, hop: hop / sr };
}

function percentile(a: Float32Array, p: number) { const c = Array.from(a).sort((x, y) => x - y); return c[Math.min(c.length - 1, Math.floor(p * c.length))] ?? -100; }

/** bolne ke tukde [start,end] (seconds) */
export function speechSegments(x: Float32Array, sr: number): { segs: [number, number][]; hop: number } {
  const { db, hop } = frames(x, sr);
  if (!db.length) return { segs: [], hop };
  const floor = percentile(db, 0.1);
  const top = percentile(db, 0.95);
  const thr = floor + Math.max(9, 0.28 * (top - floor));
  const on = new Uint8Array(db.length);
  for (let i = 0; i < db.length; i++) on[i] = db[i] > thr ? 1 : 0;
  // chhote gap bharo (<60ms), chhote blips hatao (<60ms)
  const fill = (v: number, gapFrames: number) => { let i = 0; while (i < on.length) { if (on[i] === v) { let j = i; while (j < on.length && on[j] === v) j++; if (j - i < gapFrames && i > 0 && j < on.length) for (let k = i; k < j; k++) on[k] = 1 - v; i = j; } else i++; } };
  fill(0, 6);
  fill(1, 5);
  const segs: [number, number][] = [];
  let i = 0;
  while (i < on.length) {
    if (on[i]) { let j = i; while (j < on.length && on[j]) j++; segs.push([i * hop, j * hop]); i = j; } else i++;
  }
  return { segs, hop };
}

export function alignWords(x: Float32Array, sr: number, tokens: string[], raws: string[] = tokens): AlignResult {
  const review: Review[] = [];
  const dur = x.length / sr;
  const { segs } = speechSegments(x, sr);
  if (!segs.length || !tokens.length) {
    return { words: estimateWords(tokens, dur), speechStart: 0, speechEnd: dur, matched: 0, gaps: 0, silentTail: 0, review: [{ level: 'warn', msg: 'Awaaz mein bolne wali aawaz nahi mili — timing andaza hai.' }] };
  }
  const s0 = segs[0][0];
  const s1 = segs[segs.length - 1][1];
  // andar ki khamoshiyan (pauses)
  const gaps: { a: number; b: number; mid: number; len: number }[] = [];
  for (let i = 0; i + 1 < segs.length; i++) { const a = segs[i][1], b = segs[i + 1][0]; if (b - a >= 0.09) gaps.push({ a, b, mid: (a + b) / 2, len: b - a }); }
  // gap < 90ms ko segment mein jod do
  const merged: [number, number][] = [];
  for (const sg of segs) { const l = merged[merged.length - 1]; if (l && sg[0] - l[1] < 0.09) l[1] = sg[1]; else merged.push([sg[0], sg[1]]); }

  const W = tokens.map(weightOf);
  const P = raws.map(pauseOf);
  const cumW: number[] = [0];
  for (let i = 0; i < W.length; i++) cumW.push(cumW[i] + W[i]);
  const totalW = cumW[W.length];
  const speechTotal = merged.reduce((a, [x1, y1]) => a + (y1 - x1), 0);
  // speech-time (khamoshi nikal kar) → asli waqt
  const cumSeg: number[] = [0];
  merged.forEach(([a, b], i) => cumSeg.push(cumSeg[i] + (b - a)));
  const real = (u: number) => {
    const uu = Math.max(0, Math.min(speechTotal, u));
    for (let i = 0; i < merged.length; i++) if (uu <= cumSeg[i + 1] + 1e-9) return merged[i][0] + (uu - cumSeg[i]);
    return merged[merged.length - 1][1];
  };
  const speechPos = (t: number) => { // asli waqt → speech-time
    let acc = 0;
    for (const [a, b] of merged) { if (t <= a) return acc; if (t <= b) return acc + (t - a); acc += b - a; }
    return acc;
  };

  // boundary candidates = wo lafz jin ke baad punctuation hai (i ke baad)
  const bounds: { after: number; strength: number; frac: number }[] = [];
  for (let i = 0; i < tokens.length - 1; i++) if (P[i] > 0) bounds.push({ after: i, strength: P[i], frac: cumW[i + 1] / totalW });
  const gapFrac = merged.length ? gaps.map((gp) => speechPos(gp.a) / speechTotal) : [];

  // DP: gaps (G) ko bounds (B) se milao, ba-tarteeb
  const G = gaps.length, B = bounds.length;
  const INF = 1e9;
  const skipGap = 1.2;
  const skipB = (b: { strength: number }) => (b.strength > 1 ? 2.2 : 0.35);
  const dp: number[][] = Array.from({ length: G + 1 }, () => new Array(B + 1).fill(INF));
  const bk: number[][] = Array.from({ length: G + 1 }, () => new Array(B + 1).fill(0));
  dp[0][0] = 0;
  for (let g = 0; g <= G; g++) for (let b = 0; b <= B; b++) {
    const cur = dp[g][b];
    if (cur >= INF) continue;
    if (g < G && cur + skipGap < dp[g + 1][b]) { dp[g + 1][b] = cur + skipGap; bk[g + 1][b] = 1; }
    if (b < B && cur + skipB(bounds[b]) < dp[g][b + 1]) { dp[g][b + 1] = cur + skipB(bounds[b]); bk[g][b + 1] = 2; }
    if (g < G && b < B) {
      const dx = (gapFrac[g] - bounds[b].frac) * Math.max(8, tokens.length) / 4; // lafzon mein farq
      const lenOK = gaps[g].len > (bounds[b].strength > 1 ? 0.22 : 0.12) ? 0 : 0.8;
      const c = cur + dx * dx + lenOK;
      if (c < dp[g + 1][b + 1]) { dp[g + 1][b + 1] = c; bk[g + 1][b + 1] = 3; }
    }
  }
  const match: { gap: number; bound: number }[] = [];
  { let g = G, b = B; while (g > 0 || b > 0) { const m = bk[g][b]; if (m === 3) { match.push({ gap: g - 1, bound: b - 1 }); g--; b--; } else if (m === 1) g--; else if (m === 2) b--; else break; } }
  match.reverse();

  // anchors: (lafz index, waqt jahan wo lafz khatam hota hai = gap.a, agla lafz shuru = gap.b)
  const words: Word[] = new Array(tokens.length);
  let wi = 0;
  let tStart = merged[0][0];
  const place = (from: number, to: number, tA: number, tB: number) => { // tokens [from,to) ko [tA,tB] speech mein baanto
    if (to <= from) return;
    const uA = speechPos(tA), uB = speechPos(tB);
    const wsum = cumW[to] - cumW[from];
    for (let i = from; i < to; i++) {
      const a = uA + ((cumW[i] - cumW[from]) / wsum) * (uB - uA);
      const b = uA + ((cumW[i + 1] - cumW[from]) / wsum) * (uB - uA);
      words[i] = { i, w: tokens[i], t: real(a + 1e-6), end: real(b - 1e-6 < a ? a : b - 1e-6) };
    }
  };
  for (const m of match) {
    const bnd = bounds[m.bound];
    place(wi, bnd.after + 1, tStart, gaps[m.gap].a);
    wi = bnd.after + 1;
    tStart = gaps[m.gap].b;
  }
  place(wi, tokens.length, tStart, merged[merged.length - 1][1]);
  // monotonic + chhoti asar
  for (let i = 0; i < words.length; i++) {
    if (!words[i]) words[i] = { i, w: tokens[i], t: s0, end: s0 };
    if (i > 0 && words[i].t < words[i - 1].end) { words[i].t = words[i - 1].end; if (words[i].end < words[i].t) words[i].end = words[i].t + 0.05; }
  }
  /* lafzon ke beech ki chhoti "dip" par boundary ko chipka do (zyada sahi) */
  {
    const { db, hop } = frames(x, sr);
    const at = (t: number) => Math.max(0, Math.min(db.length - 1, Math.round(t / hop)));
    const win = Math.round(0.11 / hop);
    for (let i = 0; i + 1 < words.length; i++) {
      const b = words[i].end;
      if (Math.abs(words[i + 1].t - b) > 0.02) continue; // pause ke saath wali boundary rehne do
      const c = at(b);
      let best = c, lo = Infinity, maxL = -Infinity, maxR = -Infinity;
      for (let k = Math.max(0, c - win); k <= Math.min(db.length - 1, c + win); k++) { if (db[k] < lo) { lo = db[k]; best = k; } }
      for (let k = Math.max(0, best - win); k < best; k++) maxL = Math.max(maxL, db[k]);
      for (let k = best + 1; k <= Math.min(db.length - 1, best + win); k++) maxR = Math.max(maxR, db[k]);
      if (Math.min(maxL, maxR) - lo < 4) continue;
      const nb = best * hop;
      const minLen = 0.05;
      if (nb - words[i].t < minLen || words[i + 1].end - nb < minLen) continue;
      words[i].end = nb;
      words[i + 1].t = nb;
    }
  }
  const wps = tokens.length / Math.max(0.5, s1 - s0);
  if (wps < 0.9 || wps > 5.2) review.push({ level: 'warn', msg: `Bolne ki raftar ${wps.toFixed(1)} lafz/sec hai — shayad script aur awaaz mein farq hai ya awaaz mein shor/music hai; timing kam sahi ho sakti hai.` });
  const frac = G ? match.length / G : 1;
  if (G >= 3 && frac < 0.5) review.push({ level: 'info', msg: 'Awaaz ke rukne ke maqamat script ke commas se kam mil rahe hain — lafzon ka waqt andaza hai.' });
  return { words, speechStart: s0, speechEnd: s1, matched: match.length, gaps: G, review, silentTail: Math.max(0, dur - s1) };
}
