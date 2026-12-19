/**
 * v24: Awaaz ka mix — narration + (chunni hui) SFX + halki music, sab offline synthesize hota hai (koi sound file nahi).
 * SFX sirf plan ke `cues` par bajte hain (har cut par nahi). Music narration ke neeche khud dheemi ho jati hai (ducking).
 */
import type { Cue, Plan } from './types';

const noiseBuf = (ctx: BaseAudioContext, sec: number, seed = 1) => {
  const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * sec), ctx.sampleRate);
  const d = b.getChannelData(0);
  let s = seed;
  for (let i = 0; i < d.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; d[i] = (s / 0xffffffff) * 2 - 1; }
  return b;
};

function env(g: GainNode, t: number, a: number, peak: number, d: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}

export function scheduleCue(ctx: BaseAudioContext, dest: AudioNode, c: Cue) {
  const t = c.t, v = (c.gain ?? 1) * 0.5;
  const out = ctx.createGain(); out.connect(dest);
  const noise = () => { const s = ctx.createBufferSource(); s.buffer = noiseBuf(ctx, 2, Math.floor(c.t * 1000) + 7); return s; };
  switch (c.kind) {
    case 'whoosh': {
      const s = noise(), f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.9;
      f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(3200, t + 0.55);
      env(out, t, 0.25, v * 0.8, 0.5); s.connect(f).connect(out); s.start(t); s.stop(t + 0.9); break;
    }
    case 'tick': {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 1400;
      env(out, t, 0.002, v * 0.35, 0.03); o.connect(out); o.start(t); o.stop(t + 0.06); break;
    }
    case 'riser': {
      const s = noise(), f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(5000, t + 1.1);
      env(out, t, 0.9, v * 0.45, 0.3); s.connect(f).connect(out); s.start(t); s.stop(t + 1.4); break;
    }
    case 'impact': {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(34, t + 0.55);
      env(out, t, 0.004, v * 1.0, 0.65); o.connect(out); o.start(t); o.stop(t + 0.8);
      const s = noise(), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900; const g2 = ctx.createGain(); env(g2, t, 0.002, v * 0.5, 0.18);
      s.connect(f).connect(g2).connect(dest); s.start(t); s.stop(t + 0.3); break;
    }
    case 'paper': {
      const s = noise(), f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 3200; f.Q.value = 0.7;
      env(out, t, 0.02, v * 0.35, 0.2); s.connect(f).connect(out); s.start(t); s.stop(t + 0.35); break;
    }
    case 'pop': {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(520, t); o.frequency.exponentialRampToValueAtTime(880, t + 0.07);
      env(out, t, 0.004, v * 0.4, 0.12); o.connect(out); o.start(t); o.stop(t + 0.2); break;
    }
  }
}

/** halki ambient pad — lambi chords, dheemi harkat; koi chhota note-pattern repeat nahi hota */
function music(ctx: BaseAudioContext, dest: AudioNode, dur: number, speech: [number, number][]) {
  const bus = ctx.createGain(); bus.gain.value = 0;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.4;
  bus.connect(lp).connect(dest);
  const chords = [[220, 261.63, 329.63], [174.61, 220, 261.63], [196, 246.94, 293.66], [164.81, 207.65, 246.94], [220, 277.18, 329.63]];
  const step = 9;
  for (let i = 0, t = 0; t < dur + step; i++, t += step) {
    const ch = chords[(i * 3 + (i >> 2)) % chords.length];
    for (const [k, f] of ch.entries()) {
      for (const det of [-6, 5]) {
        const o = ctx.createOscillator(); o.type = k === 0 ? 'sawtooth' : 'triangle'; o.frequency.value = f * (k === 0 ? 0.5 : 1); o.detune.value = det + Math.sin(i + k) * 4;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.05, t + step * 0.4); g.gain.linearRampToValueAtTime(0.0001, t + step + 2.5);
        o.connect(g).connect(bus); o.start(t); o.stop(t + step + 2.6);
      }
    }
  }
  // ducking: bolte waqt dheemi, khamoshi mein thori oonchi
  const hi = 0.5, lo = 0.17;
  bus.gain.setValueAtTime(hi * 0.8, 0);
  let last = 0;
  for (const [a, b] of speech) {
    if (a - last > 0.5) bus.gain.linearRampToValueAtTime(hi, Math.min(dur, last + 0.4));
    bus.gain.linearRampToValueAtTime(lo, Math.max(0, a - 0.05)); bus.gain.setValueAtTime(lo, b);
    last = b;
  }
  bus.gain.linearRampToValueAtTime(hi * 0.9, Math.min(dur, last + 0.6));
  bus.gain.linearRampToValueAtTime(0, dur);
}

/** words → bolne ke ghere [(start,end)], <0.6s ke gap jod kar */
export function speechRanges(plan: Plan): [number, number][] {
  const r: [number, number][] = [];
  for (const w of plan.words) { const l = r[r.length - 1]; if (l && w.t - l[1] < 0.6) l[1] = w.end; else r.push([w.t, w.end]); }
  return r;
}

export async function renderMix(plan: Plan, voice: AudioBuffer | null, sampleRate = 48000): Promise<AudioBuffer> {
  const dur = Math.ceil(plan.duration * sampleRate);
  const ctx = new OfflineAudioContext(2, dur, sampleRate);
  const master = ctx.createGain(); master.gain.value = 0.95; master.connect(ctx.destination);
  if (voice) { const s = ctx.createBufferSource(); s.buffer = voice; const g = ctx.createGain(); g.gain.value = 1; s.connect(g).connect(master); s.start(0); }
  if (plan.options.sfx) for (const c of plan.cues) scheduleCue(ctx, master, c);
  if (plan.options.music) music(ctx, master, plan.duration, speechRanges(plan));
  return ctx.startRendering();
}

export function bufferToWav(b: AudioBuffer): Blob {
  const ch = b.numberOfChannels, n = b.length, sr = b.sampleRate;
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true); out.setUint32(24, sr, true); out.setUint32(28, sr * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, n * ch * 2, true);
  const data = Array.from({ length: ch }, (_, c) => b.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, data[c][i])); out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2; }
  return new Blob([out], { type: 'audio/wav' });
}

/** Word SRT: har lafz ek cue (Premiere / CapCut mein word-sync ke liye) ya jumla-wise */
export function makeSrt(plan: Plan, mode: 'words' | 'phrases' = 'phrases'): string {
  const f = (t: number) => { const ms = Math.max(0, Math.round(t * 1000)); const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000), x = ms % 1000; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(x).padStart(3, '0')}`; };
  const cues: { a: number; b: number; s: string }[] = [];
  if (mode === 'words') for (const w of plan.words) cues.push({ a: w.t, b: Math.max(w.end, w.t + 0.08), s: w.w });
  else {
    let cur: typeof plan.words = [];
    const flush = () => { if (cur.length) cues.push({ a: cur[0].t, b: cur[cur.length - 1].end, s: cur.map((w) => w.w).join(' ') }); cur = []; };
    for (const w of plan.words) { cur.push(w); if (/[.!?]$/.test(w.w) || cur.length >= 9) flush(); }
    flush();
  }
  return cues.map((c, i) => `${i + 1}\n${f(c.a)} --> ${f(c.b)}\n${c.s}\n`).join('\n');
}
