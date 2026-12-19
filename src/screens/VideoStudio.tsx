import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Select } from '../components/Select';
import { useToast } from '../components/ui';
import { saveBlobFile } from '../lib/files';
import { DEFAULT_MODEL, GEMINI_KEY, MODELS, VOICES } from '../lib/gemini';
import { errorText } from '../lib/utils';
import { bufferToWav, makeSrt, renderMix } from '../video/audio';
import { loadAssets, type Store } from '../video/assets';
import { exportMp4, webCodecsOk } from '../video/export';
import { findImage } from '../video/lookup';
import { decodeBlob, imagePlan, planFromScript, speak, transcribe, type Progress } from '../video/pipeline';
import { renderFrame } from '../video/render';
import { parseScript } from '../video/script';
import { buildShortPlan, loadLong, pickHighlights, type Highlight, type LongVideo } from '../video/shorts';
import { DEFAULT_OPTIONS, type Plan, type PlanOptions } from '../video/types';

/**
 * v24: 🎬 Video Studio — script ya awaaz se documentary-style video (map, tareekh, log, graph, quote, SFX),
 * tasveeron se video, aur lambi video se Shorts. Sab kuch is PC par banta hai; Supabase par kuch nahi jata.
 */
type Mode = 'script' | 'voice' | 'image' | 'shorts';
type Busy = { stage: string; pct: number } | null;
const DRAFT = 'khr-video-draft-v1';
const STYLES = [{ k: '', label: 'Normal' }, { k: 'a calm, authoritative documentary narrator', label: 'Documentary' }, { k: 'an energetic, punchy YouTube explainer narrator', label: 'Energetic' }];
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const SAMPLE = `VOICEOVER:
In 1963, a boy was born in Taiwan. Thirty years later, three friends met in San Jose, California. By 2012, their company was worth $148 billion. Then, on Monday, November 9, 2026, it lost $200 billion in one day.

VISUALS:
Map zoom, date in the corner, a falling counter.`;

function sizeFor(q: '720' | '1080', aspect: '16:9' | '9:16') {
  const [a, b] = q === '720' ? [1280, 720] : [1920, 1080];
  return aspect === '16:9' ? { width: a, height: b } : { width: b, height: a };
}

function Toggle({ on, set, label, hint }: { on: boolean; set: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className={'vid-tog' + (on ? ' on' : '')} title={hint}>
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
      <span className="vid-sw" aria-hidden="true" /> <span>{label}</span>
    </label>
  );
}

/* ------------------------------ preview ------------------------------ */
function Preview({ plan, store, audioUrl, clip, clipStart }: { plan: Plan; store: Store; audioUrl: string | null; clip?: HTMLVideoElement | null; clipStart?: number }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const au = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const clock = useRef({ base: 0, at: 0 });
  const tRef = useRef(0);
  const vertical = plan.options.aspect === '9:16';
  const PW = vertical ? 360 : 854, PH = vertical ? 640 : 480;

  const draw = useCallback((tt: number) => {
    const c = cv.current; if (!c) return;
    const x = c.getContext('2d'); if (!x) return;
    renderFrame(x, plan, tt, c.width, c.height, store, Math.round(tt * 30));
  }, [plan, store]);

  useEffect(() => { // plan badle to dobara draw
    tRef.current = Math.min(tRef.current, plan.duration);
    setT(tRef.current);
    if (au.current) au.current.currentTime = tRef.current;
    draw(tRef.current);
  }, [plan, draw]);

  useEffect(() => {
    if (!playing) { clip?.pause(); return; }
    let raf = 0;
    const a = au.current;
    clock.current = { base: tRef.current, at: performance.now() };
    if (a && audioUrl) { a.currentTime = tRef.current; void a.play().catch(() => {}); }
    if (clip) { clip.currentTime = (clipStart || 0) + tRef.current; void clip.play().catch(() => {}); }
    const loop = () => {
      const tt = a && audioUrl ? a.currentTime : clock.current.base + (performance.now() - clock.current.at) / 1000;
      if (tt >= plan.duration - 0.02) { setPlaying(false); a?.pause(); tRef.current = plan.duration; setT(plan.duration); draw(plan.duration); return; }
      if (clip && Math.abs(clip.currentTime - ((clipStart || 0) + tt)) > 0.3) clip.currentTime = (clipStart || 0) + tt;
      tRef.current = tt; setT(tt); draw(tt);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); a?.pause(); clip?.pause(); };
  }, [playing, audioUrl, plan.duration, draw, clip, clipStart]);

  function seek(v: number) {
    tRef.current = v; setT(v);
    if (au.current) au.current.currentTime = v;
    clock.current = { base: v, at: performance.now() };
    if (clip) { clip.currentTime = (clipStart || 0) + v; clip.onseeked = () => draw(v); }
    draw(v);
  }
  return (
    <div className="vid-prev">
      <div className="vid-frame" style={{ aspectRatio: `${PW} / ${PH}`, maxWidth: vertical ? 300 : '100%' }}>
        <canvas ref={cv} width={PW} height={PH} onClick={() => setPlaying((p) => !p)} />
      </div>
      {audioUrl && <audio ref={au} src={audioUrl} preload="auto" />}
      <div className="vid-ctl">
        <button type="button" className="btn sm" onClick={() => { if (!playing && tRef.current >= plan.duration - 0.05) seek(0); setPlaying((p) => !p); }}>{playing ? '⏸ Pause' : '▶ Play'}</button>
        <input type="range" min={0} max={plan.duration} step={0.01} value={t} onChange={(e) => seek(Number(e.target.value))} aria-label="Seek" />
        <span className="muted tiny num">{fmt(t)} / {fmt(plan.duration)}</span>
      </div>
    </div>
  );
}

/* ------------------------------ screen ------------------------------ */
export default function VideoStudio() {
  const toast = useToast();
  const draft = useMemo(() => { try { return JSON.parse(localStorage.getItem(DRAFT) || '{}') as Record<string, unknown>; } catch { return {}; } }, []);
  const [mode, setMode] = useState<Mode>((draft.mode as Mode) || 'script');
  const [script, setScript] = useState<string>((draft.script as string) || '');
  const [voiceText, setVoiceText] = useState<string>((draft.voiceText as string) || '');
  const [voice, setVoice] = useState<string>((draft.voice as string) || 'Charon');
  const [model, setModel] = useState<string>((draft.model as string) || DEFAULT_MODEL);
  const [styleK, setStyleK] = useState<string>((draft.style as string) || '');
  const [quality, setQuality] = useState<'720' | '1080'>((draft.quality as '720' | '1080') || '720');
  const [aspect, setAspect] = useState<'16:9' | '9:16'>((draft.aspect as '16:9' | '9:16') || '16:9');
  const [sfx, setSfx] = useState(draft.sfx !== false);
  const [graphs, setGraphs] = useState(draft.graphs !== false);
  const [broll, setBroll] = useState(draft.broll !== false);
  const [music, setMusic] = useState(!!draft.music);
  const [captions, setCaptions] = useState<'off' | 'words' | 'phrase'>((draft.captions as 'off' | 'words' | 'phrase') || 'off');
  const [palette, setPalette] = useState<PlanOptions['palette']>((draft.palette as PlanOptions['palette']) || 'auto');
  const [density, setDensity] = useState<PlanOptions['density']>((draft.density as PlanOptions['density']) || 'normal');
  const [perImage, setPerImage] = useState(4.2);
  const [shortCount, setShortCount] = useState(3);
  const [shortLen, setShortLen] = useState(45);
  const [fit, setFit] = useState<'fill' | 'fit'>('fill');
  const [focus, setFocus] = useState(0.5);
  const [shortText, setShortText] = useState('');
  const [pendingFile, setPendingFile] = useState<File | null>(null);

  const [busy, setBusy] = useState<Busy>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [mixUrl, setMixUrl] = useState<string | null>(null);
  const [store, setStore] = useState<Store | null>(null);
  const [voiceFile, setVoiceFile] = useState<File | null>(null);
  const [images, setImages] = useState<{ id: string; name: string; url: string }[]>([]);
  const [lv, setLv] = useState<LongVideo | null>(null);
  const [hls, setHls] = useState<Highlight[]>([]);
  const [hlIdx, setHlIdx] = useState(-1);
  const [credits, setCredits] = useState<Record<string, string>>({});
  const [portraits, setPortraits] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [exp, setExp] = useState<{ pct: number; stage: string } | null>(null);
  const [expInfo, setExpInfo] = useState('');

  const abort = useRef<AbortController | null>(null);
  const voiceBuf = useRef<AudioBuffer | null>(null);
  const voiceKey = useRef('');
  const mixBuf = useRef<AudioBuffer | null>(null);
  const mixBlob = useRef<Blob | null>(null);

  useEffect(() => {
    try { localStorage.setItem(DRAFT, JSON.stringify({ mode, script, voiceText, voice, model, style: styleK, quality, aspect, sfx, graphs, broll, music, captions, palette, density })); } catch { /* bhar gaya */ }
  }, [mode, script, voiceText, voice, model, styleK, quality, aspect, sfx, graphs, broll, music, captions, palette, density]);
  useEffect(() => () => { if (mixUrl) URL.revokeObjectURL(mixUrl); }, [mixUrl]);

  const options = useCallback((): PlanOptions => ({ ...DEFAULT_OPTIONS, ...sizeFor(quality, mode === 'shorts' ? '9:16' : aspect), aspect: mode === 'shorts' ? '9:16' : aspect, sfx, graphs, broll, music, captions: mode === 'shorts' && captions === 'off' ? 'words' : captions, palette, density }), [quality, aspect, mode, sfx, graphs, broll, music, captions, palette, density]);

  const progress: Progress = (stage, pct) => setBusy({ stage, pct });
  const ensureStore = async () => { if (store) return store; setBusy({ stage: 'Map aur fonts load ho rahe hain', pct: 0.02 }); const s = await loadAssets(); setStore(s); return s; };

  async function finalize(p: Plan, voice: AudioBuffer | null, st: Store) {
    setBusy({ stage: 'Awaaz aur effects mix ho rahe hain', pct: 0.9 });
    const mix = voice || p.options.sfx || p.options.music ? await renderMix(p, voice) : null;
    mixBuf.current = mix;
    mixBlob.current = mix ? bufferToWav(mix) : null;
    setMixUrl((old) => { if (old) URL.revokeObjectURL(old); return mixBlob.current ? URL.createObjectURL(mixBlob.current) : null; });
    setPlan(p);
    void st;
  }

  /** tasveerein khud dhoondna (Wikipedia / Commons, sirf licensed) */
  async function lookupMedia(p: Plan, st: Store, signal: AbortSignal): Promise<{ changed: boolean; pp: Record<string, string>; ph: Record<string, string> }> {
    const need = p.review.filter((r) => r.ref && /^(?:person|photo):/.test(r.ref));
    const pp = { ...portraits }, ph = { ...photos }, cr = { ...credits };
    if (!need.length || !broll || (typeof navigator !== 'undefined' && !navigator.onLine)) return { changed: false, pp, ph };
    let changed = false;
    for (let i = 0; i < need.length; i++) {
      if (signal.aborted) break;
      const ref = need[i].ref!;
      const kind = ref.startsWith('person:') ? 'person' : 'landmark';
      const name = ref.slice(ref.indexOf(':') + 1);
      setBusy({ stage: `Tasveer dhoondi ja rahi hai: ${name}`, pct: 0.8 + (i / need.length) * 0.08 });
      try {
        const f = await Promise.race([findImage(name, kind, signal), new Promise<null>((r) => setTimeout(() => r(null), 9000))]);
        if (!f) continue;
        const id = (kind === 'person' ? 'p-' : 'l-') + name.toLowerCase().replace(/\W+/g, '-');
        await st.put(id, f.blob);
        if (kind === 'person') pp[name] = id; else ph[name.toLowerCase()] = id;
        cr[id] = `${name}: ${f.credit} — ${f.source}`;
        changed = true;
      } catch { /* is shakhs ke liye nameplate */ }
    }
    if (changed) { setPortraits(pp); setPhotos(ph); setCredits(cr); }
    return { changed, pp, ph };
  }

  async function generate() {
    if (busy) return;
    abort.current = new AbortController();
    const signal = abort.current.signal;
    setPlan(null);
    try {
      const st = await ensureStore();
      const opt = options();
      let p: Plan, v: AudioBuffer | null = null;
      if (mode === 'script') {
        if (!script.trim()) throw new Error('Pehle script likhein.');
        const parsed = parseScript(script);
        if (!parsed.narration) throw new Error('Bolne ke liye narration nahi mili. "VOICEOVER:" ke baad script likhein.');
        const key = [parsed.narration, voice, model, styleK].join('|');
        if (voiceBuf.current && voiceKey.current === key) v = voiceBuf.current;
        else { v = (await speak(parsed.narration, { voice, style: styleK, model, signal, onProgress: progress })).buffer; voiceBuf.current = v; voiceKey.current = key; }
        setBusy({ stage: 'Plan ban raha hai', pct: 0.7 });
        p = (await planFromScript(script, v, opt, { portraits, photos })).plan;
      } else if (mode === 'voice') {
        if (!voiceFile) throw new Error('Pehle awaaz ki file chunein (mp3 / wav / m4a / mp4).');
        setBusy({ stage: 'Awaaz khul rahi hai', pct: 0.05 });
        v = await decodeBlob(voiceFile);
        voiceBuf.current = v; voiceKey.current = '';
        let txt = voiceText.trim();
        if (!txt) {
          if (!GEMINI_KEY) throw new Error('Awaaz ka text nahi diya aur Gemini key bhi nahi — neeche text paste karein.');
          txt = await transcribe(v, progress, signal);
          setVoiceText(txt);
        }
        setBusy({ stage: 'Lafzon ka waqt nikala ja raha hai', pct: 0.6 });
        p = (await planFromScript('VOICEOVER:\n' + txt, v, opt, { portraits, photos, mode: 'voice', title: voiceFile.name.replace(/\.[^.]+$/, '') })).plan;
      } else if (mode === 'image') {
        if (!images.length) throw new Error('Kam az kam ek tasveer chunein.');
        for (const im of images) if (!st.has(im.id)) await st.put(im.id, await (await fetch(im.url)).blob());
        let base: Plan;
        if (script.trim()) {
            const parsed = parseScript(script);
          const key = [parsed.narration, voice, model, styleK].join('|');
          if (voiceBuf.current && voiceKey.current === key) v = voiceBuf.current;
          else { v = (await speak(parsed.narration, { voice, style: styleK, model, signal, onProgress: progress })).buffer; voiceBuf.current = v; voiceKey.current = key; }
          base = (await planFromScript(script, v, opt, { portraits, photos, mode: 'image' })).plan;
        } else {
          const dur = Math.max(3, images.length * perImage);
          base = { v: 1, title: 'Slideshow', mode: 'image', duration: dur, options: { ...opt, music: true }, narration: '', words: [], scenes: [{ id: 's', t0: 0, t1: dur, palette: 'night', bg: 'dark', cam: [] }], layers: [], cues: [], review: [], assets: {} };
        }
        p = imagePlan(base, images, perImage);
      } else {
        if (!lv || hlIdx < 0) throw new Error('Pehle video chunein aur ek hissa select karein.');
        setBusy({ stage: 'Short ka plan ban raha hai', pct: 0.5 });
        const r = await buildShortPlan(lv, hls[hlIdx], opt, focus, fit);
        st.clips.set('long', lv.el);
        p = r.plan; v = r.audio;
      }
      const lk = await lookupMedia(p, st, signal);
      if (lk.changed && (mode === 'script' || mode === 'voice')) {
        setBusy({ stage: 'Plan dobara ban raha hai (tasveerein ke saath)', pct: 0.9 });
        const txt = mode === 'voice' ? 'VOICEOVER:\n' + voiceText : script;
        p = (await planFromScript(txt, v, opt, { portraits: lk.pp, photos: lk.ph, mode: mode === 'voice' ? 'voice' : 'script' })).plan;
      }
      await finalize(p, v, st);
      toast('🎬 Video tayyar — preview chala kar dekhein');
    } catch (e) {
      if ((e as Error).name !== 'AbortError' && !/cancel|Rok diya/i.test(String(e))) toast(errorText(e));
    } finally { setBusy(null); abort.current = null; }
  }

  /** tasveer badli / toggles badle → bina nayi awaaz banaye plan dobara */
  async function rebuild() {
    if (busy || !plan || !store) return;
    try {
      setBusy({ stage: 'Plan dobara ban raha hai', pct: 0.5 });
      const opt = options();
      let p: Plan = plan;
      if (mode === 'script') p = (await planFromScript(script, voiceBuf.current, opt, { portraits, photos })).plan;
      else if (mode === 'voice') p = (await planFromScript('VOICEOVER:\n' + voiceText, voiceBuf.current, opt, { portraits, photos, mode: 'voice' })).plan;
      else if (mode === 'image') { await generate(); return; }
      else { await generate(); return; }
      await finalize(p, voiceBuf.current, store);
    } catch (e) { toast(errorText(e)); } finally { setBusy(null); }
  }

  async function uploadFor(ref: string, f: File) {
    if (!store) return;
    const kind = ref.startsWith('person:') ? 'person' : 'photo';
    const name = ref.slice(ref.indexOf(':') + 1);
    const id = (kind === 'person' ? 'p-' : 'l-') + name.toLowerCase().replace(/\W+/g, '-');
    await store.put(id, f);
    if (kind === 'person') setPortraits((m) => ({ ...m, [name]: id })); else setPhotos((m) => ({ ...m, [name]: id }));
    setCredits((c) => ({ ...c, [id]: `${name}: aap ki apni file (${f.name})` }));
    toast('Tasveer lag gayi — "Plan dobara banayein" dabayein');
  }

  /* --- long video --- */
  async function pickLong(f: File) {
    abort.current = new AbortController();
    try {
      setLv(null); setHls([]); setHlIdx(-1); setPlan(null);
      const v = await loadLong(f, progress, abort.current.signal, shortText.trim() || undefined);
      setLv(v);
      toast(`✅ ${fmt(v.duration)} ki video samajh li (${v.words.length} lafz)`);
      setBusy({ stage: 'Behtareen hisse chune ja rahe hain', pct: 0.05 });
      const h = await pickHighlights(v, { count: shortCount, min: Math.max(15, shortLen - 20), max: shortLen + 15 }, progress, abort.current.signal);
      setHls(h); setHlIdx(h.length ? 0 : -1);
      if (!h.length) toast('Koi munasib hissa nahi mila — lambai badal kar try karein');
    } catch (e) { if ((e as Error).name !== 'AbortError') toast(errorText(e)); } finally { setBusy(null); abort.current = null; }
  }
  async function rePick() {
    if (!lv || busy) return;
    abort.current = new AbortController();
    try { const h = await pickHighlights(lv, { count: shortCount, min: Math.max(15, shortLen - 20), max: shortLen + 15 }, progress, abort.current.signal); setHls(h); setHlIdx(h.length ? 0 : -1); }
    catch (e) { toast(errorText(e)); } finally { setBusy(null); abort.current = null; }
  }

  /* --- export --- */
  async function doExport() {
    if (!plan || !store || exp) return;
    abort.current = new AbortController();
    setExp({ pct: 0, stage: 'Shuru' }); setExpInfo('');
    try {
      const sz = sizeFor(quality, plan.options.aspect);
      const clip = plan.mode === 'shorts' ? lv?.el : null;
      const start = plan.layers.find((l) => l.kind === 'clip');
      const { blob, info } = await exportMp4(plan, store, {
        ...sz, fps: 30, audio: mixBuf.current, signal: abort.current.signal,
        onProgress: (pct, stage) => setExp({ pct, stage }),
        beforeFrame: clip && start && start.kind === 'clip' ? async (t) => { await seekTo(clip, start.srcStart + t); } : undefined
      });
      const name = 'KHR-' + plan.title.replace(/[^\w]+/g, '-').slice(0, 40) + '-' + Date.now().toString(36) + '.mp4';
      toast(await saveBlobFile(blob, name));
      setExpInfo(info);
    } catch (e) { toast(errorText(e)); } finally { setExp(null); abort.current = null; }
  }
  const stop = () => abort.current?.abort();
  const busyAny = !!busy || !!exp;

  const counts = useMemo(() => {
    if (!plan) return '';
    const c: Record<string, number> = {};
    for (const l of plan.layers) c[l.kind] = (c[l.kind] || 0) + 1;
    const lab: [string, string][] = [['region', '🗺 countries/states'], ['pin', '📍 pins'], ['route', '✈ routes'], ['person', '🧑 people'], ['photo', '🖼 cards'], ['graph', '📊 graphs'], ['quote', '❝ quotes'], ['stamp', '🔖 stamps'], ['date', '📅 dates'], ['key', '🔤 key phrases'], ['list', '☰ lists'], ['chapter', '📖 chapters']];
    return lab.filter(([k]) => c[k]).map(([k, t]) => `${c[k]} ${t.slice(2)}`).join(' · ') + ` · ${plan.cues.length} sound cues`;
  }, [plan]);
  const missing = plan?.review.filter((r) => r.ref && /^(?:person|photo):/.test(r.ref)) || [];

  return (
    <div className="studio vid">
      <header className="studio-head">
        <h1>Video Studio</h1>
        <p className="muted">Script ya awaaz dein — map, tareekh, log, graph, quote aur sound khud sahi lafz par lagte hain. Neeche wala caption box nahi, sirf zaroori cheezein.</p>
      </header>

      <div className="vid-tabs" role="tablist">
        {([['script', '✍ Script to Video'], ['voice', '🎙 Voice to Video'], ['image', '🖼 Image to Video'], ['shorts', '✂ Long video → Shorts']] as [Mode, string][]).map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={mode === k} className={'chip' + (mode === k ? ' on' : '')} disabled={busyAny} onClick={() => { setMode(k); setPlan(null); }}>{l}</button>
        ))}
      </div>
      {!webCodecsOk() && <p className="note">⚠ Is browser mein MP4 export nahi chalega. KHR Production ki Windows app (ya naya Chrome / Edge) istemal karein. Preview phir bhi chalta hai.</p>}

      <div className="studio-grid">
        <section className="studio-main">
          {/* ---------- input ---------- */}
          {(mode === 'script' || mode === 'image') && (
            <div className="script-box">
              <textarea value={script} onChange={(e) => setScript(e.target.value)} spellCheck={false} data-notr aria-label="Script"
                placeholder={mode === 'image' ? 'Narration (optional). Khali chhorein to sirf tasveerein + music.' : 'VOICEOVER:\nYahan bolne wali script likhein…\n\nVISUALS:\n(directions yahan — ye kabhi bole nahi jate)'} />
              <div className="script-foot">
                <span className="muted small">{script.length} characters</span>
                <button type="button" className="linkbtn" onClick={() => setScript(SAMPLE)}>Namoona dalein</button>
                <label className="linkbtn" style={{ cursor: 'pointer' }}>TXT import
                  <input type="file" accept=".txt,text/plain" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setScript(await f.text()); e.target.value = ''; }} />
                </label>
                {script && <button type="button" className="linkbtn" onClick={() => setScript('')}>Saaf karein</button>}
              </div>
            </div>
          )}
          {mode === 'voice' && (
            <div className="vid-box">
              <label className="btn block" style={{ cursor: 'pointer', textAlign: 'center' }}>{voiceFile ? '🎙 ' + voiceFile.name : '🎙 Awaaz ki file chunein (mp3 / wav / m4a / mp4)'}
                <input type="file" accept="audio/*,video/*" hidden onChange={(e) => { setVoiceFile(e.target.files?.[0] || null); e.target.value = ''; }} />
              </label>
              <div className="script-box" style={{ marginTop: 8 }}>
                <textarea value={voiceText} onChange={(e) => setVoiceText(e.target.value)} spellCheck={false} data-notr aria-label="Awaaz ka text"
                  placeholder={GEMINI_KEY ? 'Awaaz ka text (optional). Khali chhorein to Gemini khud text nikaal lega.' : 'Awaaz mein jo bola gaya hai wo text yahan paste karein.'} />
              </div>
              <p className="muted tiny m0">Text jitna sahi hoga, timing utni sahi aati hai. Entity rules abhi English text ke liye hain.</p>
            </div>
          )}
          {mode === 'image' && (
            <div className="vid-box">
              <label className="btn block" style={{ cursor: 'pointer', textAlign: 'center' }}>🖼 Tasveerein chunein ({images.length})
                <input type="file" accept="image/*" multiple hidden onChange={(e) => { const fs = Array.from(e.target.files || []); setImages((all) => [...all, ...fs.map((f, i) => ({ id: 'img' + Date.now().toString(36) + i, name: f.name, url: URL.createObjectURL(f) }))]); e.target.value = ''; }} />
              </label>
              {images.length > 0 && (
                <div className="vid-thumbs">
                  {images.map((im, i) => (
                    <div key={im.id} className="vid-th"><img src={im.url} alt="" /><span className="num">{i + 1}</span>
                      <button type="button" aria-label="Hatayein" onClick={() => setImages((a) => a.filter((x) => x.id !== im.id))}>✕</button></div>
                  ))}
                </div>
              )}
              {!script.trim() && <label className="vid-rng">Har tasveer: <b className="num">{perImage.toFixed(1)}s</b><input type="range" min={2} max={9} step={0.2} value={perImage} onChange={(e) => setPerImage(Number(e.target.value))} /></label>}
            </div>
          )}
          {mode === 'shorts' && (
            <div className="vid-box">
              <label className="btn block" style={{ cursor: 'pointer', textAlign: 'center' }}>{lv ? '🎞 ' + lv.name + ' · ' + fmt(lv.duration) : '🎞 Lambi video chunein'}
                <input type="file" accept="video/*" hidden disabled={busyAny} onChange={(e) => { const f = e.target.files?.[0]; if (f) { setPendingFile(f); void pickLong(f); } e.target.value = ''; }} />
              </label>
              <div className="tone-row" style={{ marginTop: 8 }}>
                <label className="vid-rng">Shorts: <b className="num">{shortCount}</b><input type="range" min={1} max={8} value={shortCount} onChange={(e) => setShortCount(Number(e.target.value))} /></label>
                <label className="vid-rng">Lambai: <b className="num">~{shortLen}s</b><input type="range" min={20} max={75} step={5} value={shortLen} onChange={(e) => setShortLen(Number(e.target.value))} /></label>
                {lv && <button type="button" className="btn sm" disabled={busyAny} onClick={() => void rePick()}>Dobara chunein</button>}
                {pendingFile && shortText.trim() && !busyAny && <button type="button" className="btn sm" onClick={() => void pickLong(pendingFile)}>Is transcript ke saath dobara</button>}
              </div>
              <details className="vid-cred"><summary>Transcript khud dena (optional)</summary>
                <textarea value={shortText} onChange={(e) => setShortText(e.target.value)} spellCheck={false} data-notr aria-label="Transcript" style={{ width: '100%', minHeight: 90 }} placeholder="Video mein jo bola gaya hai wo text — dene se Gemini ki zaroorat nahi, aur timing behtar hoti hai. Video chunne se pehle paste karein." />
              </details>
              {!GEMINI_KEY && !shortText.trim() && <p className="note">Gemini key nahi — to upar transcript paste karein, ya GitHub secret VITE_GEMINI_API_KEY lagayein.</p>}
              {hls.length > 0 && (
                <div className="vid-hls">
                  {hls.map((h, i) => (
                    <button key={i} type="button" className={'vid-hl' + (i === hlIdx ? ' on' : '')} onClick={() => setHlIdx(i)}>
                      <b>{i + 1}. {h.title}</b><small className="muted">{fmt(h.t0)} – {fmt(h.t1)} · {(h.t1 - h.t0).toFixed(0)}s · {h.why}</small>
                    </button>
                  ))}
                </div>
              )}
              <div className="tone-row">
                <Select value={fit} onChange={(e) => setFit(e.target.value as 'fill' | 'fit')} aria-label="Frame">
                  <option value="fill">Poori screen (center crop)</option><option value="fit">Video beech mein + blur background</option>
                </Select>
                {fit === 'fill' && <label className="vid-rng">Frame position<input type="range" min={0} max={1} step={0.05} value={focus} onChange={(e) => setFocus(Number(e.target.value))} /></label>}
              </div>
            </div>
          )}

          {/* ---------- awaaz (script / image) ---------- */}
          {(mode === 'script' || (mode === 'image' && script.trim())) && (
            <div className="tone">
              <div className="tone-row">
                <Select value={voice} onChange={(e) => setVoice(e.target.value)} aria-label="Awaaz">
                  {VOICES.map((v) => <option key={v.name} value={v.name}>{v.name} · {v.style} ({v.gender})</option>)}
                </Select>
                <Select value={styleK} onChange={(e) => setStyleK(e.target.value)} aria-label="Andaaz">
                  {STYLES.map((s) => <option key={s.label} value={s.k}>{s.label}</option>)}
                </Select>
                <Select className="model-pick" value={model} onChange={(e) => setModel(e.target.value)} aria-label="Model">
                  {MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </Select>
              </div>
            </div>
          )}

          {/* ---------- options ---------- */}
          <div className="vid-opts">
            <Toggle on={sfx} set={setSfx} label="SFX" hint="Sirf chunni hui jagahon par (chapter, graph, stamp, route) — har cut par nahi" />
            <Toggle on={graphs} set={setGraphs} label="2D graphs" hint="Script mein jo raqam hon wohi animate hote hain" />
            <Toggle on={broll} set={setBroll} label="B-roll / tasveerein" hint="Logon aur landmarks ki licensed tasveer khud dhoondna (internet chahiye)" />
            <Toggle on={music} set={setMusic} label="Music" hint="Halki ambient music, bolte waqt dheemi" />
          </div>
          <div className="tone-row">
            <Select value={captions} onChange={(e) => setCaptions(e.target.value as typeof captions)} aria-label="Captions">
              <option value="off">Captions band</option><option value="words">Captions: lafz-ba-lafz</option><option value="phrase">Captions: jumla</option>
            </Select>
            {mode !== 'shorts' && <Select value={aspect} onChange={(e) => setAspect(e.target.value as '16:9' | '9:16')} aria-label="Aspect"><option value="16:9">16:9 (YouTube)</option><option value="9:16">9:16 (Shorts / Reels)</option></Select>}
            <Select value={quality} onChange={(e) => setQuality(e.target.value as '720' | '1080')} aria-label="Quality"><option value="720">720p</option><option value="1080">1080p</option></Select>
            <Select value={palette} onChange={(e) => setPalette(e.target.value as PlanOptions['palette'])} aria-label="Rang"><option value="auto">Rang: Auto</option><option value="blue">Blue</option><option value="red">Red (tension)</option><option value="archive">Archive (sepia)</option><option value="night">Night</option></Select>
            <Select value={density} onChange={(e) => setDensity(e.target.value as PlanOptions['density'])} aria-label="Visuals"><option value="calm">Kam visuals</option><option value="normal">Normal</option><option value="rich">Zyada visuals</option></Select>
          </div>

          <div className="gen-bar">
            {busy ? (
              <div className="gen-busy" role="status">
                <div className="dl-bar"><i style={{ width: Math.round(busy.pct * 100) + '%' }} /></div>
                <span>{busy.stage} · {Math.round(busy.pct * 100)}%</span>
                <button type="button" className="btn sm" onClick={stop}>Rokein</button>
              </div>
            ) : (
              <button type="button" className="btn primary block" disabled={busyAny} onClick={() => void generate()}>
                {mode === 'shorts' ? '✂ Ye Short banayein' : '🎬 Video banayein'}
              </button>
            )}
          </div>
        </section>

        {/* ---------- preview + review ---------- */}
        <aside className="studio-side">
          {!plan && <div className="empty"><b>Preview yahan aayega</b>Script likh kar "Video banayein" dabayein. Pehli dafa map aur fonts load hone mein thora waqt lagta hai.</div>}
          {plan && store && (
            <>
              <Preview plan={plan} store={store} audioUrl={mixUrl} clip={plan.mode === 'shorts' ? lv?.el : null} clipStart={(plan.layers.find((l) => l.kind === 'clip') as { srcStart?: number } | undefined)?.srcStart} />
              <p className="muted tiny">{counts}</p>
              <div className="vid-actions">
                {exp ? (
                  <div className="gen-busy"><div className="dl-bar"><i style={{ width: Math.round(exp.pct * 100) + '%' }} /></div><span>{exp.stage} · {Math.round(exp.pct * 100)}%</span><button type="button" className="btn sm" onClick={stop}>Rokein</button></div>
                ) : (
                  <>
                    <button type="button" className="btn primary" disabled={busyAny || !webCodecsOk()} onClick={() => void doExport()}>⬇ MP4 export</button>
                    <button type="button" className="btn" disabled={busyAny} onClick={async () => toast(await saveBlobFile(new Blob([makeSrt(plan, 'phrases')], { type: 'text/plain' }), 'KHR-subtitles.srt'))}>SRT</button>
                    <button type="button" className="btn" disabled={busyAny} onClick={async () => toast(await saveBlobFile(new Blob([makeSrt(plan, 'words')], { type: 'text/plain' }), 'KHR-words.srt'))}>Word SRT</button>
                    {mixBlob.current && <button type="button" className="btn" disabled={busyAny} onClick={async () => toast(await saveBlobFile(mixBlob.current!, 'KHR-audio-mix.wav'))}>WAV</button>}
                    <button type="button" className="btn" disabled={busyAny} onClick={async () => toast(await saveBlobFile(new Blob([JSON.stringify(plan, null, 1)], { type: 'application/json' }), 'KHR-video-plan.json'))}>Plan JSON</button>
                  </>
                )}
              </div>
              {expInfo && <p className="muted tiny">✅ {expInfo}</p>}

              <div className="vid-box">
                <div className="vid-rowhead"><b>Review</b>
                  {(mode === 'script' || mode === 'voice') && <button type="button" className="btn sm" disabled={busyAny} onClick={() => void rebuild()}>↻ Plan dobara banayein</button>}
                </div>
                {plan.review.length === 0 && <p className="muted small m0">Sab theek lag raha hai.</p>}
                {plan.review.map((r, i) => <p key={i} className={'vid-rv ' + r.level}>{r.level === 'warn' ? '⚠ ' : r.level === 'error' ? '⛔ ' : 'ℹ '}{r.msg}</p>)}
                {missing.length > 0 && (
                  <div className="vid-miss">
                    {Array.from(new Set(missing.map((m) => m.ref!))).map((ref) => (
                      <label key={ref} className="btn sm" style={{ cursor: 'pointer' }}>⬆ {ref.slice(ref.indexOf(':') + 1)} ki tasveer
                        <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadFor(ref, f); e.target.value = ''; }} />
                      </label>
                    ))}
                  </div>
                )}
                {Object.keys(credits).length > 0 && (
                  <details className="vid-cred"><summary>Credits (video description mein dein)</summary>
                    <pre data-notr>{Object.values(credits).join('\n')}</pre>
                  </details>
                )}
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

function seekTo(v: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((res) => {
    if (Math.abs(v.currentTime - t) < 0.001 && v.readyState >= 2) return res();
    const done = () => { v.removeEventListener('seeked', done); clearTimeout(to); res(); };
    const to = window.setTimeout(done, 1500);
    v.addEventListener('seeked', done);
    v.currentTime = t;
  });
}
