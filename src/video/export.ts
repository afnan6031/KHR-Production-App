/**
 * v24: MP4 export — WebCodecs (H.264, GPU ho to NVENC/Media Foundation) + mp4-muxer.
 * Frame by frame render hota hai (preview jaisa hi), isliye PC dheema ho tab bhi frame nahi chhoot-ta.
 */
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { renderFrame, type Assets } from './render';
import type { Plan } from './types';

export interface ExportOpts { width: number; height: number; fps: number; bitrate?: number; audio?: AudioBuffer | null; onProgress?: (p: number, stage: string) => void; signal?: AbortSignal; beforeFrame?: (t: number) => Promise<void> | void }

export function webCodecsOk(): boolean { return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined'; }

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function pickVideo(w: number, h: number, fps: number, bitrate: number) {
  const mbs = Math.ceil(w / 16) * Math.ceil(h / 16);
  const avc = mbs * fps > 245760 ? (mbs * fps > 522240 ? 'avc1.640033' : 'avc1.64002A') : 'avc1.640028';
  const tries: { codec: string; mux: 'avc' | 'vp9' | 'av1'; hw: 'prefer-hardware' | 'prefer-software' }[] = [
    { codec: avc, mux: 'avc', hw: 'prefer-hardware' }, { codec: avc, mux: 'avc', hw: 'prefer-software' },
    { codec: 'vp09.00.40.08', mux: 'vp9', hw: 'prefer-hardware' }, { codec: 'vp09.00.40.08', mux: 'vp9', hw: 'prefer-software' }
  ];
  for (const t of tries) {
    const cfg: VideoEncoderConfig = { codec: t.codec, width: w, height: h, bitrate, framerate: fps, hardwareAcceleration: t.hw, latencyMode: 'quality' };
    try { const s = await VideoEncoder.isConfigSupported(cfg); if (s.supported) return { cfg, mux: t.mux, hw: t.hw }; } catch { /* agla */ }
  }
  throw new Error('Is PC / browser mein video encode (H.264 / VP9) support nahi mila.');
}

async function pickAudio(ab: AudioBuffer): Promise<{ cfg: AudioEncoderConfig; kind: 'aac' | 'opus' }> {
  const ch = Math.min(2, ab.numberOfChannels), sr = ab.sampleRate;
  const ok = (c: AudioEncoderConfig) => AudioEncoder.isConfigSupported(c).then((s) => !!s.supported).catch(() => false);
  const aac: AudioEncoderConfig = { codec: 'mp4a.40.2', sampleRate: sr, numberOfChannels: ch, bitrate: 160000 };
  if (typeof AudioEncoder !== 'undefined' && (await ok(aac))) return { cfg: aac, kind: 'aac' };
  const opus: AudioEncoderConfig = { codec: 'opus', sampleRate: sr, numberOfChannels: ch, bitrate: 128000 };
  if (typeof AudioEncoder !== 'undefined' && (await ok(opus))) return { cfg: opus, kind: 'opus' };
  throw new Error('Audio encoder nahi mila (AAC / Opus)');
}

async function encodeAudio(muxer: Muxer<ArrayBufferTarget>, ab: AudioBuffer, cfg: AudioEncoderConfig, onP: (p: number) => void, signal?: AbortSignal) {
  const ch = Math.min(2, ab.numberOfChannels), sr = ab.sampleRate;
  let err: Error | null = null;
  const enc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => { err = e instanceof Error ? e : new Error(String(e)); } });
  enc.configure(cfg);
  const N = ab.length, chunk = 4800 * 4;
  const data = Array.from({ length: ch }, (_, c) => ab.getChannelData(c));
  for (let o = 0; o < N; o += chunk) {
    if (signal?.aborted) throw new Error('Export cancel ho gaya');
    if (err) throw err;
    const n = Math.min(chunk, N - o);
    const planar = new Float32Array(n * ch);
    for (let c = 0; c < ch; c++) planar.set(data[c].subarray(o, o + n), c * n);
    const ad = new AudioData({ format: 'f32-planar', sampleRate: sr, numberOfFrames: n, numberOfChannels: ch, timestamp: Math.round((o / sr) * 1e6), data: planar });
    enc.encode(ad); ad.close();
    while (enc.encodeQueueSize > 12) await sleep(2);
    onP(o / N);
  }
  await enc.flush(); enc.close();
  if (err) throw err;
}

export async function exportMp4(plan: Plan, A: Assets, o: ExportOpts): Promise<{ blob: Blob; info: string }> {
  if (!webCodecsOk()) throw new Error('Is browser mein WebCodecs nahi hai — KHR Production ki Windows app (ya naya Chrome/Edge) istemal karein.');
  const W = even(o.width), H = even(o.height), fps = o.fps;
  const total = Math.ceil(plan.duration * fps);
  const bitrate = o.bitrate ?? Math.round(Math.max(2.5e6, Math.min(14e6, W * H * fps * 0.09)));
  const pick = await pickVideo(W, H, fps, bitrate);
  const target = new ArrayBufferTarget();
  const au = o.audio ? await pickAudio(o.audio) : null;
  const muxer = new Muxer({
    target,
    video: { codec: pick.mux, width: W, height: H, frameRate: fps },
    ...(au && o.audio ? { audio: { codec: au.kind, sampleRate: o.audio.sampleRate, numberOfChannels: Math.min(2, o.audio.numberOfChannels) } } : {}),
    fastStart: 'in-memory'
  });
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { alpha: false })!;
  let encErr: Error | null = null;
  const enc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => { encErr = e instanceof Error ? e : new Error(String(e)); } });
  enc.configure(pick.cfg);
  const t0 = performance.now();
  let msRender = 0, msWait = 0;
  for (let i = 0; i < total; i++) {
    if (o.signal?.aborted) { try { enc.close(); } catch { /* */ } throw new Error('Export cancel ho gaya'); }
    if (encErr) throw encErr;
    const t = i / fps;
    await o.beforeFrame?.(t);
    const r0 = performance.now();
    renderFrame(ctx, plan, t, W, H, A, i);
    const f = new VideoFrame(cv, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
    enc.encode(f, { keyFrame: i % (fps * 2) === 0 });
    f.close();
    const r1 = performance.now();
    while (enc.encodeQueueSize > 6) await sleep(1);
    msRender += r1 - r0; msWait += performance.now() - r1;
    if (i % 5 === 0) { o.onProgress?.((i / total) * (au ? 0.92 : 0.98), `Frame ${i}/${total}`); await sleep(0); }
  }
  await enc.flush(); enc.close();
  if (encErr) throw encErr;
  if (au && o.audio) { o.onProgress?.(0.94, 'Audio encode'); await encodeAudio(muxer, o.audio, au.cfg, (p) => o.onProgress?.(0.94 + p * 0.05, 'Audio encode'), o.signal); }
  muxer.finalize();
  o.onProgress?.(1, 'Mukammal');
  const secs = (performance.now() - t0) / 1000;
  return { blob: new Blob([target.buffer], { type: 'video/mp4' }), info: `${pick.mux.toUpperCase()} · ${pick.hw === 'prefer-hardware' ? 'GPU/hardware encoder' : 'software encoder'}${au ? ' · ' + au.kind.toUpperCase() + ' audio' : ' · bina audio'} · ${secs.toFixed(0)}s mein (frame banana ${(msRender / total).toFixed(0)} ms, encoder ka intezar ${(msWait / total).toFixed(0)} ms per frame)` };
}
