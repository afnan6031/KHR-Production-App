/**
 * v24: Script + awaaz ke timing → poori video ka Plan.
 * Har cheez us lafz par aati hai jab wo bola jata hai (word-timing se). Camera ek hi lagataar chalta hai (map kabhi "cut" nahi hota).
 * Neeche ke caption box ki jagah sirf zaroori cheezein dikhti hain: tareekh, jagah, naam, raqam, quote, daawa — aur awaaz wahi sunai deti hai.
 */
import { analyze, fmtValue, iconFor, type Analysis, type Ent } from './entities';
import { featOf, loadGeo, placeOfFeat, type GeoData } from './geo';
import { distDeg, fitVspan, routePt } from './math';
import type { ParsedScript } from './script';
import type { CamKey, Cue, Ease, Layer, Palette, Place, Plan, PlanOptions, Review, Scene, Word } from './types';

export interface BuildInput {
  script: ParsedScript;
  geo: GeoData;
  words: Word[];
  duration: number;
  options: PlanOptions;
  title?: string;
  mode?: Plan['mode'];
  /** user ne jin logon ki tasveer di (naam) — baqi sirf nameplate */
  portraits?: Record<string, string>;
  /** landmark / photo ke liye user ki dee hui tasveer: key = naam (lowercase) */
  photos?: Record<string, string>;
}

const TENSION = /^(?:spy|spies|alleged|allegedly|investigation|investigating|scandal|fraud|crash|crashed|plunge|plunged|war|attack|attacked|killed|lawsuit|sued|arrested|charged|secret|secretly|apology|fired|fire|resign|resigned|collapse|collapsed|smear|accused|denied|hack|hacked|leak|leaked|crisis)$/i;
const PAL_ACCENT: Record<Palette, string> = { blue: '#4cc2ff', red: '#ff4a3d', archive: '#c9603c', night: '#8aa4ff' };
let uid = 0;
const nid = (p: string) => p + ++uid;

export async function buildPlanAsync(inp: Omit<BuildInput, 'geo'>): Promise<Plan> {
  return buildPlan({ ...inp, geo: await loadGeo() });
}

export function buildPlan(inp: BuildInput): Plan {
  uid = 0;
  const { script, geo, words, options } = inp;
  const narration = script.narration;
  const A: Analysis = analyze(geo, narration, Object.keys(inp.portraits || {}));
  const toks = A.toks;
  const review: Review[] = [...script.review, ...A.review];
  const N = Math.min(toks.length, words.length);
  const tm = (i: number) => words[Math.max(0, Math.min(words.length - 1, i))]?.t ?? 0;
  const te = (i: number) => words[Math.max(0, Math.min(words.length - 1, i))]?.end ?? 0;
  const lastEnd = words.length ? words[words.length - 1].end : 0;
  const duration = Math.max(inp.duration, lastEnd + 0.9);
  const aspect = options.width / options.height;
  const sentOf = (i: number) => Math.max(0, A.sentences.findIndex((s) => i >= s.a && i <= s.b));
  const sentEnd = (i: number) => te(A.sentences[sentOf(i)]?.b ?? i);
  const layers: Layer[] = [];
  const ents = A.ents.filter((e) => e.at < N);
  const wantDense = options.density === 'rich';
  const calm = options.density === 'calm';

  /* ---------------- 1) tareekhen (corner date) ---------------- */
  const dates = ents.filter((e): e is Extract<Ent, { k: 'date' }> => e.k === 'date').sort((a, b) => a.at - b.at);
  const yearTimeline: { t: number; y: number }[] = [];
  dates.forEach((d, i) => {
    const t0 = Math.max(0, tm(d.at) - 0.05);
    const nxt = dates[i + 1];
    const t1 = nxt ? Math.max(t0 + 1.8, tm(nxt.at) - 0.05) : duration;
    layers.push({ kind: 'date', id: nid('d'), t0, t1: Math.min(t1, duration), text: d.display });
    if (d.year) yearTimeline.push({ t: t0, y: d.year });
  });
  const yearAt = (t: number) => { let y = 0; for (const e of yearTimeline) if (e.t <= t + 0.01) y = e.y; return y; };

  /* ---------------- 2) jagahen + camera ---------------- */
  const places = ents.filter((e): e is Extract<Ent, { k: 'place' }> => e.k === 'place');
  const routes = ents.filter((e): e is Extract<Ent, { k: 'route' }> => e.k === 'route');
  const routeSpan = (r: Extract<Ent, { k: 'route' }>) => { const a = tm(r.at); return { t0: a, t1: Math.max(te(r.end) + 1.3, a + 4.2) }; };
  const inRoute = (p: { at: number }) => routes.some((r) => p.at >= r.at && p.at <= r.end);

  const keys: CamKey[] = [];
  const view0: CamKey = { t: 0, lon: 12, lat: 28, vspan: Math.min(150, 120 / Math.min(1, aspect / 1.2)), ease: 'inout' };
  keys.push(view0);
  const camFor = (p: Place): { lon: number; lat: number; vspan: number } => {
    if ((p.kind === 'country' || p.kind === 'state') && p.geoName) {
      const f = featOf(geo, p.kind, p.geoName);
      if (f) {
        const b = f.main;
        const w = b[2] - b[0], h = b[3] - b[1];
        const lat = (b[1] + b[3]) / 2;
        return { lon: (b[0] + b[2]) / 2, lat: lat + (p.geoName === 'United States of America' ? -1 : 0), vspan: fitVspan(w, h, lat, aspect, 1.55) };
      }
    }
    if (p.kind === 'city') return { lon: p.lon, lat: p.lat, vspan: aspect < 1 ? 14 : 8 };
    if (p.kind === 'region') return { lon: p.lon, lat: p.lat, vspan: 3.2 };
    if (p.kind === 'org') return { lon: p.lon, lat: p.lat, vspan: 2.6 };
    return { lon: p.lon, lat: p.lat, vspan: 1.4 }; // landmark
  };
  let lastKey: CamKey = view0;
  const go = (t: number, cam: { lon: number; lat: number; vspan: number }, ease: Ease = 'inout', arc = true) => {
    const depart = Math.max(lastKey.t + 0.05, Math.min(t - 0.7, t - 1.1));
    const arrive = Math.max(depart + 0.7, t);
    if (depart > lastKey.t + 0.1) keys.push({ ...lastKey, t: depart, ease: 'linear' });
    const far = distDeg(lastKey, cam) > 25 || Math.max(lastKey.vspan, cam.vspan) / Math.min(lastKey.vspan, cam.vspan) > 5;
    if (arc && far && arrive - depart > 1.0) {
      const mid = { t: (depart + arrive) / 2, lon: (lastKey.lon + cam.lon) / 2 + (Math.abs(lastKey.lon - cam.lon) > 180 ? 180 : 0), lat: (lastKey.lat + cam.lat) / 2, vspan: Math.min(160, Math.max(lastKey.vspan, cam.vspan, distDeg(lastKey, cam) * 1.3) * 1.15), ease: 'inout' as Ease };
      keys.push(mid);
    }
    const k: CamKey = { t: arrive, ...cam, ease };
    keys.push(k);
    lastKey = k;
  };

  // ek jumle mein kai jagahen ho to dono ek saath frame mein
  type Tgt = { t: number; ents: Extract<Ent, { k: 'place' }>[] };
  const targets: Tgt[] = [];
  for (const p of places) {
    if (inRoute(p)) continue;
    const last = targets[targets.length - 1];
    if (last && sentOf(last.ents[0].at) === sentOf(p.at) && !last.ents.some((x) => x.res.place.name === p.res.place.name)) last.ents.push(p);
    else if (last && last.ents.length === 1 && last.ents[0].res.place.name === p.res.place.name && tm(p.at) - last.t < 8) continue;
    else targets.push({ t: tm(p.at), ents: [p] });
  }
  type Ev = { t: number; run: () => void };
  const evs: Ev[] = [];
  for (const tg of targets) {
    evs.push({ t: tg.t, run: () => {
      if (tg.ents.length === 1) { go(tg.t + 0.35, camFor(tg.ents[0].res.place)); return; }
      const cs = tg.ents.map((e) => camFor(e.res.place));
      const lon = cs.reduce((a, c) => a + c.lon, 0) / cs.length, lat = cs.reduce((a, c) => a + c.lat, 0) / cs.length;
      const spread = Math.max(...cs.map((c) => distDeg(c, { lon, lat }))) * 2.4;
      go(tg.t + 0.35, { lon, lat, vspan: Math.min(150, Math.max(spread / Math.min(1.4, aspect), ...cs.map((c) => c.vspan) as number[]) * 1.1) });
    } });
  }
  for (const r of routes) {
    const { t0, t1 } = routeSpan(r);
    evs.push({ t: t0, run: () => {
      const a = r.from.place, b = r.to.place;
      const cA = camFor(a), cB = camFor(b);
      const d = distDeg(a, b);
      const mp = routePt(a, b, 0.5);
      const frame = { lon: mp.lon, lat: mp.lat, vspan: Math.min(150, Math.max(cA.vspan, cB.vspan, (d * 1.5) / Math.min(1.5, aspect), 6)) };
      go(t0 + 0.2, frame);
      const steps = 6;
      for (let s = 1; s <= steps; s++) {
        const u = s / steps;
        const p = routePt(a, b, 0.08 + u * 0.84);
        const tt = t0 + 0.9 + (t1 - t0 - 1.7) * u;
        const k: CamKey = { t: Math.max(lastKey.t + 0.1, tt), lon: p.lon, lat: p.lat, vspan: frame.vspan * (0.9 - 0.25 * Math.sin(u * Math.PI)), ease: 'linear' };
        keys.push(k); lastKey = k;
      }
      go(t1 + 0.4, cB);
    } });
  }
  evs.sort((x, y) => x.t - y.t).forEach((e) => e.run());
  if (!keys.some((k) => k !== view0)) {
    // koi jagah nahi — halki si harkat
    keys.push({ t: duration, lon: view0.lon + 6, lat: view0.lat, vspan: view0.vspan * 0.9, ease: 'inout' });
  } else {
    const l = keys[keys.length - 1];
    if (duration - l.t > 1) keys.push({ t: duration, lon: l.lon + l.vspan * 0.02, lat: l.lat, vspan: l.vspan * 0.94, ease: 'inout' });
  }
  // chhoti pehli zoom-in agar pehli jagah 3 second ke baad ho
  const hasGeo = places.length > 0 || routes.length > 0;

  /* region / pin layers */
  const showPlace = (p: Extract<Ent, { k: 'place' }>) => {
    const t0 = Math.max(0, tm(p.at) - 0.05);
    const t1 = Math.min(duration, Math.max(sentEnd(p.end) + 1.0, t0 + 3));
    const pl = p.res.place;
    if (p.res.kind === 'country' || p.res.kind === 'state') {
      layers.push({ kind: 'region', id: nid('r'), t0, t1, geo: { type: p.res.kind, name: pl.geoName || pl.name }, color: '', label: pl.name.toUpperCase() });
    } else {
      layers.push({ kind: 'pin', id: nid('p'), t0, t1, lon: pl.lon, lat: pl.lat, label: pl.kind === 'org' ? pl.name.toUpperCase() + ' · HQ' : pl.name.toUpperCase(), ring: true });
    }
  };
  for (const p of places) if (!inRoute(p)) showPlace(p);

  /* route */
  for (const r of routes) {
    const { t0, t1 } = routeSpan(r);
    layers.push({ kind: 'pin', id: nid('p'), t0: Math.max(0, t0 - 0.2), t1: t1 + 1.2, lon: r.from.place.lon, lat: r.from.place.lat, label: r.from.place.name.toUpperCase(), ring: false });
    layers.push({ kind: 'pin', id: nid('p'), t0: t0 + 1.2, t1: t1 + 1.8, lon: r.to.place.lon, lat: r.to.place.lat, label: r.to.place.name.toUpperCase(), ring: true });
    layers.push({ kind: 'route', id: nid('rt'), t0, t1, from: r.from.place, to: r.to.place, plane: r.mode !== 'road' });
    for (const x of [r.from, r.to]) if (x.kind === 'country' || x.kind === 'state') layers.push({ kind: 'region', id: nid('r'), t0: Math.max(0, t0 - 0.2), t1: t1 + 1.5, geo: { type: x.kind, name: x.place.geoName || x.place.name }, color: '', label: undefined });
  }

  /* ---------------- 3) log ---------------- */
  const persons = ents.filter((e): e is Extract<Ent, { k: 'person' }> => e.k === 'person');
  const seenPerson = new Map<string, number>();
  const missing = new Set<string>();
  persons.forEach((p) => {
    const t0 = Math.max(0, tm(p.at) - 0.1);
    const prev = seenPerson.get(p.name.toLowerCase());
    if (prev !== undefined && t0 - prev < 14) return; // baar baar na dikhao
    seenPerson.set(p.name.toLowerCase(), t0);
    const sameSent = persons.filter((q) => sentOf(q.at) === sentOf(p.at));
    const idx = sameSent.indexOf(p);
    const asset = inp.portraits?.[p.name] || inp.portraits?.[p.name.toLowerCase()];
    if (!asset) missing.add(p.name);
    layers.push({ kind: 'person', id: nid('pe'), t0, t1: Math.min(duration, Math.max(sentEnd(p.end) + 1.4, t0 + 3.2)), name: p.name, role: p.title, asset, pos: { x: aspect < 1 ? 0.5 : idx % 2 === 0 ? 0.66 : 0.34, y: aspect < 1 ? 0.28 : 0.46 } });
  });
  for (const n of missing) review.push({ level: 'info', msg: `"${n}" ki tasveer nahi — nameplate (initials) lagega. Sahi tasveer Review mein upload ya link se de sakte hain; galat shakhs ki tasveer kabhi nahi lagayi jati.`, ref: 'person:' + n });

  /* landmarks: tasveer-card (White House aur Capitol alag alag) */
  const lm = places.filter((p) => p.res.place.kind === 'landmark');
  lm.forEach((p) => {
    const t0 = Math.max(0, tm(p.at) - 0.05);
    const same = lm.filter((q) => sentOf(q.at) === sentOf(p.at));
    const idx = same.indexOf(p);
    const key = p.res.place.name.toLowerCase();
    const asset = inp.photos?.[key];
    layers.push({ kind: 'photo', id: nid('ph'), t0, t1: Math.min(duration, Math.max(sentEnd(p.end) + 1.4, t0 + 3.4)), caption: p.res.place.name.toUpperCase(), asset, icon: key, pos: { x: aspect < 1 ? 0.5 : same.length > 1 ? (idx === 0 ? 0.3 : 0.72) : 0.72, y: aspect < 1 ? (idx === 0 ? 0.3 : 0.62) : 0.5 }, tilt: idx % 2 ? -3.5 : 3, tape: true, size: 0.34 });
    if (!asset) review.push({ level: 'info', msg: `"${p.res.place.name}" ki asli tasveer nahi — vector illustration lagegi. Apni photo dena chahein to Review mein upload karein.`, ref: 'photo:' + key });
  });

  /* ---------------- 4) quote, daawe ---------------- */
  for (const e of ents) {
    if (e.k === 'quote') {
      const ctx = toks.slice(Math.max(0, e.at - 10), e.end + 8).map((t) => t.low).join(' ');
      const style = /\b(?:email|e-mail|memo|letter|wrote|message|note|post|tweet)\b/.test(ctx) ? 'email' : 'paper';
      const t0 = Math.max(0, tm(e.at) - 0.35);
      layers.push({ kind: 'quote', id: nid('q'), t0, t1: Math.min(duration, te(e.end) + 1.8), text: e.text, by: e.by, style, times: Array.from({ length: e.end - e.at + 1 }, (_, k) => tm(e.at + k)) });
    }
  }
  const claims = ents.filter((e): e is Extract<Ent, { k: 'claim' }> => e.k === 'claim');
  const stampPos = aspect < 1 ? [{ x: 0.5, y: 0.34 }, { x: 0.5, y: 0.52 }, { x: 0.5, y: 0.7 }] : [{ x: 0.26, y: 0.34 }, { x: 0.3, y: 0.66 }, { x: 0.22, y: 0.5 }];
  const colorsC: ('blue' | 'gold' | 'red')[] = ['blue', 'gold', 'red'];
  claims.forEach((c, i) => {
    const grp = claims.filter((x) => sentOf(x.at) === sentOf(c.at) || Math.abs(tm(x.at) - tm(c.at)) < 6);
    const gi = Math.max(0, grp.indexOf(c));
    const t0 = Math.max(0, tm(c.at) - 0.05);
    const group0 = tm(grp[0].at);
    const t1 = Math.min(duration, Math.max(te(grp[grp.length - 1].end) + 2.2, group0 + 5.5));
    const danger = /smear|false|hoax|baseless|denied|lie/i.test(c.text);
    layers.push({ kind: 'stamp', id: nid('s'), t0, t1, text: c.text.toUpperCase(), color: danger ? 'red' : colorsC[gi % 2], pos: stampPos[gi % stampPos.length], tilt: gi % 2 ? 2.2 : -2.4 });
    void i;
  });

  /* ---------------- 5) raqam / graph ---------------- */
  const money = ents.filter((e): e is Extract<Ent, { k: 'money' }> => e.k === 'money');
  if (options.graphs) for (const m of money) {
    const t0 = Math.max(0, tm(m.at) - 0.15);
    const nxt = toks.slice(m.end + 1, m.end + 7).map((t) => t.low).join(' ');
    const span = /\b(?:in (?:one|a single|a) (?:day|week|month|year|session)|overnight|in one day|in a day|today)\b/.exec(nxt);
    const t1 = Math.min(duration, Math.max(te(Math.min(N - 1, m.end + (span ? 4 : 1))) + 2.0, t0 + 3.6));
    const neg = m.dir === 'down';
    const before = toks.slice(Math.max(0, m.at - 7), m.at).map((t) => t.low);
    const subj = [...before].reverse().find((w) => /^(?:sales|revenue|profit|profits|income|market|stock|shares|value|price|users|subscribers|views|growth|loss|losses|debt|cost|costs|salary|exports|imports|population)$/.test(w));
    const title = subj ? subj.toUpperCase() : undefined;
    if (m.style === 'counter') {
      const n = m.nums[0];
      layers.push({ kind: 'graph', id: nid('g'), t0, t1, style: 'counter', unit: m.unit, currency: m.cur, items: [{ label: '', value: n.value, t: tm(m.at) }], negative: neg, sign: neg ? '-' : m.dir === 'up' ? '+' : '', title, text: '' });
    } else if (m.style === 'compare') {
      layers.push({ kind: 'graph', id: nid('g'), t0, t1, style: 'bars', unit: m.unit, currency: m.cur, title, items: m.nums.map((n) => ({ label: fmtValue(n.value, { scale: n.scale, cur: n.cur, pct: n.pct }), value: n.value, t: tm(n.at) })), negative: neg });
    } else {
      layers.push({ kind: 'graph', id: nid('g'), t0, t1: Math.min(duration, te(m.end) + 2.4), style: 'line', unit: m.unit, currency: m.cur, title, items: m.nums.map((n) => ({ label: fmtValue(n.value, { scale: n.scale, cur: n.cur, pct: n.pct }), value: n.value, t: tm(n.at) })), negative: neg });
    }
    if (span) layers.push({ kind: 'stamp', id: nid('s'), t0: tm(m.end + 1 + span[0].split(' ').length - 1), t1: Math.min(duration, tm(m.end + 1) + 4.5), text: span[0].toUpperCase().replace('TODAY', 'TODAY'), color: 'red', pos: aspect < 1 ? { x: 0.5, y: 0.78 } : { x: 0.24, y: 0.78 }, tilt: -3 });
    if (m.style === 'compare' && m.nums.length === 2 && m.nums[1].value !== m.nums[0].value) { /* graph khud hi direction dikhata hai */ }
  }

  /* ---------------- 6) list, icons, key phrases ---------------- */
  const lists = ents.filter((e): e is Extract<Ent, { k: 'list' }> => e.k === 'list');
  const LC = ['#9be34a', '#ffffff', '#ffd23f', '#ff9f43', '#7fd1ff', '#ff6b6b'];
  for (const l of lists) {
    layers.push({ kind: 'list', id: nid('l'), t0: Math.max(0, tm(l.at) - 0.1), t1: Math.min(duration, te(l.end) + 2.4), items: l.items.map((it, i) => ({ text: it.text.toUpperCase(), t: tm(it.at), color: LC[i % LC.length], icon: iconFor(it.text.split(' ').pop() || '') || undefined })), pos: { x: 0.5, y: aspect < 1 ? 0.7 : 0.22 } });
  }
  const used = (t: number) => layers.some((l) => l.kind !== 'date' && l.kind !== 'region' && l.kind !== 'pin' && l.kind !== 'caption' && l.t0 <= t + 0.2 && l.t1 > t);
  // sada icon (book, jahaz …) — sirf jab screen khali ho
  if (!calm) {
    let lastIcon = -9;
    for (const e of ents) {
      if (e.k !== 'icon') continue;
      const t = tm(e.at);
      if (t - lastIcon < 3.2 || used(t) || (!wantDense && ents.some((x) => x.k === 'route' && x.at <= e.at && x.end >= e.at))) continue;
      layers.push({ kind: 'photo', id: nid('ic'), t0: Math.max(0, t - 0.05), t1: Math.min(duration, t + 2.8), caption: toks[e.at].w.toUpperCase(), icon: e.icon, pos: { x: aspect < 1 ? 0.5 : 0.7, y: 0.5 }, tilt: 2, size: 0.24, tape: false });
      lastIcon = t;
    }
  }
  // "3 friends" jaisi chhoti key phrase + "called X" naam
  {
    const NUM = /^(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|twelve|dozen)$/i;
    let lastKey2 = -9;
    for (let i = 0; i + 1 < N; i++) {
      if (A.ents.some((x) => x.k !== 'icon' && i >= x.at && i <= x.end)) continue;
      const t = tm(i);
      if (t - lastKey2 < 4 || used(t)) continue;
      if (NUM.test(toks[i].w) && /^[a-z]{3,12}s$/i.test(toks[i + 1].w) && !/^(?:was|has|is|this|his|its|plus|yes|us)$/i.test(toks[i + 1].w) && !calm) {
        const txt = (/^\d/.test(toks[i].w) ? toks[i].w : String(NUMW[toks[i].low] ?? toks[i].w)) + ' ' + toks[i + 1].w;
        layers.push({ kind: 'key', id: nid('k'), t0: t - 0.05, t1: Math.min(duration, te(i + 1) + 1.6), text: txt.toUpperCase(), color: 'white', pos: { x: 0.5, y: aspect < 1 ? 0.6 : 0.72 } });
        lastKey2 = t;
      } else if (/^(?:called|titled|named|dubbed)$/i.test(toks[i].w) && i + 2 < N) {
        let j = i + 1;
        const s0 = j;
        while (j < N && j - s0 < 4 && (toks[j].cap || /^(?:of|the|and|to|in)$/i.test(toks[j].w)) && !/[.!?]$/.test(toks[j - 1]?.raw || '')) { j++; if (/[.,;!?]["”’']?$/.test(toks[j - 1].raw)) break; }
        if (j - s0 >= 1 && toks[s0].cap) {
          layers.push({ kind: 'key', id: nid('k'), t0: tm(s0) - 0.05, t1: Math.min(duration, te(j - 1) + 2.0), text: toks.slice(s0, j).map((x) => x.w).join(' ').toUpperCase(), color: 'gold', pos: { x: 0.5, y: aspect < 1 ? 0.62 : 0.7 } });
          lastKey2 = tm(s0);
        }
      }
    }
  }

  /* ---------------- 7) chapters ---------------- */
  script.chapters.forEach((c) => {
    const at = Math.min(N - 1, c.atWord);
    const prevEnd = at > 0 ? te(at - 1) : 0;
    const t0 = Math.max(0, Math.max(prevEnd + 0.05, tm(at) - 2.6));
    layers.push({ kind: 'chapter', id: nid('c'), t0, t1: Math.min(duration, Math.max(t0 + 2.8, tm(at) + 0.6)), kicker: c.sub ? undefined : undefined, title: c.title.toUpperCase(), sub: c.sub });
  });

  /* ---------------- 7b) ek waqt mein ek hi "bada" visual ---------------- */
  {
    const CENTER = new Set(['graph', 'quote', 'chapter', 'title', 'flag', 'timeline', 'headline']);
    const heavy = (l: Layer) => CENTER.has(l.kind) || l.kind === 'person' || (l.kind === 'photo' && !!l.tape);
    const clash = (a: Layer, b: Layer) => (CENTER.has(a.kind) && heavy(b)) || (CENTER.has(b.kind) && heavy(a));
    const sorted = layers.filter(heavy).sort((a, b) => a.t0 - b.t0);
    for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i], b = sorted[j];
      if (b.t0 >= a.t1 - 0.05) continue;
      if (!clash(a, b)) continue;
      const minA = a.kind === 'graph' ? Math.max(...a.items.map((x) => x.t)) + 1.3 : a.t0 + 0.9;
      a.t1 = Math.max(minA, b.t0 + 0.25);
    }
    // halke icon-card jab koi bada visual shuru ho to fade ho jayen
    for (const l of layers) if (l.kind === 'photo' && !l.tape) for (const c of layers) if (CENTER.has(c.kind) && c.t0 > l.t0 && c.t0 < l.t1) l.t1 = Math.min(l.t1, c.t0 + 0.1);
    // person aur photo saath hon to alag alag taraf
    for (const p of layers) if (p.kind === 'person') {
      if (layers.some((q) => q.kind === 'photo' && q.tape && q.t0 < p.t1 && q.t1 > p.t0) && aspect >= 1) p.pos = { x: 0.28, y: 0.46 };
    }
  }

  /* ---------------- 8) scenes (palette) ---------------- */
  const pal: Palette[] = A.sentences.map((s) => {
    const win = toks.slice(s.a, s.b + 1);
    const t = tm(s.a);
    const tension = win.some((x) => TENSION.test(x.w)) || ents.some((e) => (e.k === 'claim' || (e.k === 'money' && e.dir === 'down')) && e.at >= s.a && e.at <= s.b);
    const y = yearAt(t);
    if (options.palette !== 'auto') return options.palette;
    if (tension) return 'red';
    if (y && y < 2000 && hasGeo) return 'archive';
    return hasGeo ? 'blue' : 'night';
  });
  const scenes: Scene[] = [];
  A.sentences.forEach((s, i) => {
    const t0 = i === 0 ? 0 : tm(s.a) - 0.15;
    const cur = scenes[scenes.length - 1];
    const chap = script.chapters.some((c) => c.atWord === s.a);
    if (cur && cur.palette === pal[i] && !chap && t0 - cur.t0 < 16) { cur.t1 = i === A.sentences.length - 1 ? duration : tm(A.sentences[i + 1].a) - 0.15; return; }
    if (cur) cur.t1 = t0;
    scenes.push({ id: nid('sc'), t0: Math.max(0, t0), t1: i === A.sentences.length - 1 ? duration : tm(A.sentences[i + 1].a) - 0.15, palette: pal[i], bg: hasGeo ? 'map' : 'dark', cam: [] });
  });
  for (let i = scenes.length - 1; i > 0; i--) { // chhota palette-badlaav (<5.5s) pichle mein mila do
    const sc = scenes[i];
    if (sc.t1 - sc.t0 < 5.5 && !script.chapters.some((c) => tm(Math.min(N - 1, c.atWord)) >= sc.t0 - 0.2 && tm(Math.min(N - 1, c.atWord)) < sc.t1)) { scenes[i - 1].t1 = sc.t1; scenes.splice(i, 1); }
  }
  for (let i = scenes.length - 1; i > 0; i--) if (scenes[i].palette === scenes[i - 1].palette && !script.chapters.some((c) => Math.abs(tm(Math.min(N - 1, c.atWord)) - scenes[i].t0) < 0.5)) { scenes[i - 1].t1 = scenes[i].t1; scenes.splice(i, 1); }
  if (!scenes.length) scenes.push({ id: nid('sc'), t0: 0, t1: duration, palette: hasGeo ? 'blue' : 'night', bg: hasGeo ? 'map' : 'dark', cam: [] });
  scenes[0].t0 = 0;
  scenes[scenes.length - 1].t1 = duration;
  scenes[0].cam = keys;
  // region ke rang palette se
  for (const l of layers) if (l.kind === 'region') l.color = PAL_ACCENT[scenes.find((s) => l.t0 + 0.9 >= s.t0 && l.t0 + 0.9 < s.t1)?.palette || 'blue'];

  /* ---------------- 9) captions (optional) ---------------- */
  if (options.captions !== 'off') layers.push({ kind: 'caption', id: nid('cap'), t0: 0, t1: duration, mode: options.captions === 'words' ? 'words' : 'phrase' });

  /* ---------------- 10) sound cues ---------------- */
  const cues: Cue[] = [];
  if (options.sfx) {
    let lastAny = -9, lastBig = -9;
    const add = (t: number, kind: Cue['kind'], big = false, gain = 1) => {
      if (t - lastAny < 0.9 || (big && t - lastBig < 4.5)) return;
      cues.push({ t, kind, gain }); lastAny = t; if (big) lastBig = t;
    };
    const sorted = [...layers].sort((a, b) => a.t0 - b.t0);
    for (const l of sorted) {
      if (l.kind === 'chapter') add(l.t0 + 0.1, 'impact', true, 1);
      else if (l.kind === 'route') add(l.t0 + 0.15, 'whoosh', false, 0.9);
      else if (l.kind === 'graph') { if (l.style === 'counter') add(l.t0 + 0.2, 'riser', false, 0.7); else add(l.items[0].t, 'tick', false, 0.8); }
      else if (l.kind === 'stamp') add(l.t0 + 0.05, 'impact', false, 0.8);
      else if (l.kind === 'person') add(l.t0 + 0.1, 'pop', false, 0.8);
      else if (l.kind === 'photo' && l.tape) add(l.t0 + 0.05, 'paper', false, 0.8);
      else if (l.kind === 'quote') add(l.t0 + 0.05, 'paper', false, 0.8);
    }
  }

  /* ---------------- 11) jaanch / review ---------------- */
  if (script.targetSeconds && Math.abs(script.targetSeconds - duration) > Math.max(1.5, script.targetSeconds * 0.08)) {
    review.push({ level: 'warn', msg: `Aap ne ${script.targetSeconds} second maange, magar awaaz ke hisaab se video ${duration.toFixed(1)} second ki bani. Awaaz ki raftar badlein ya script ghatayein/barhayein — ya "Awaaz ke mutabiq" rehne dein.`, ref: 'length' });
  }
  if (!hasGeo && !options.broll) review.push({ level: 'info', msg: 'Script mein koi jagah nahi mili — dark typography background istemal hua. Map chahiye to script mein mulk / shehar ka naam likhein.' });
  void inp.title;
  return { v: 1, title: inp.title || (narration.split(/[.!?]/)[0] || 'Video').slice(0, 60), mode: inp.mode || 'script', duration, options, narration, words: words.slice(0, N), scenes, layers, cues, review, assets: {} };
}

const NUMW: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, dozen: 12 };
export { PAL_ACCENT, placeOfFeat };
