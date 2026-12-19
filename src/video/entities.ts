/**
 * v24: Narration mein se "cheezein" dhoondna — jagah, log, tareekh, raqam, quote, daawa/inkaar, safar, list.
 * Har cheez ke saath wo lafz-index (at..end) hota hai jahan wo bola jata hai; baad mein awaaz ke timing se asli waqt lagta hai.
 * Sab rules offline hain. Jo cheez pakki na ho wo `review` mein jati hai (galat tasveer lagane se behtar hai poochna).
 */
import { resolveName, STATE_LIST, type GeoData, type Resolved } from './geo';
import type { Review } from './types';

export interface Tok { w: string; raw: string; start: number; end: number; low: string; cap: boolean }

export function tokenizeOffsets(text: string): Tok[] {
  const out: Tok[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const raw = m[0];
    if (!/[\p{L}\p{N}$%€£₨]/u.test(raw)) continue;
    const w = raw.replace(/^[“"‘'(\[]+|[”"’'.,;:!?)\]…]+$/g, '').replace(/[’']s$/, '');
    out.push({ w, raw, start: m.index, end: m.index + raw.length, low: w.toLowerCase(), cap: /^\p{Lu}/u.test(w) });
  }
  return out;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MON3 = MONTHS.map((m) => m.slice(0, 3));
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const monthIdx = (w: string) => { const l = w.toLowerCase().replace(/\.$/, ''); const i = MONTHS.indexOf(l); return i >= 0 ? i : (l.length === 3 || l === 'sept') ? MON3.indexOf(l.slice(0, 3)) : -1; };

const STOP_FIRST = new Set(['the', 'a', 'an', 'in', 'on', 'at', 'by', 'from', 'this', 'that', 'these', 'those', 'then', 'now', 'after', 'before', 'when', 'while', 'but', 'and', 'or', 'so', 'if', 'it', 'its', 'he', 'she', 'they', 'we', 'i', 'you', 'his', 'her', 'their', 'our', 'my', 'your', 'what', 'who', 'why', 'how', 'where', 'there', 'here', 'some', 'many', 'most', 'all', 'one', 'two', 'three', 'for', 'with', 'as', 'to', 'of', 'is', 'was', 'were', 'be', 'been', 'chapter', 'today', 'yesterday', 'tomorrow', 'next', 'last', 'first', 'second', 'third', 'new', 'old', 'big', 'small', 'high', 'low', 'public', 'private', 'national', 'international', 'global', 'federal', 'dear']);
const TITLE_WORDS = new Set(['ceo', 'cfo', 'cto', 'president', 'chairman', 'chairwoman', 'chief', 'executive', 'officer', 'senator', 'governor', 'minister', 'prime', 'secretary', 'judge', 'mr', 'mrs', 'ms', 'dr', 'prof', 'professor', 'sheikh', 'general', 'king', 'queen', 'prince', 'founder', 'director', 'mayor', 'ambassador', 'sir', 'lord', 'imam', 'justice']);
const NOT_NAME = new Set([...MONTHS, ...DAYS, 'board', 'company', 'inc', 'corp', 'university', 'institute', 'bank', 'group', 'ltd', 'times', 'post', 'journal', 'news', 'house', 'senate', 'congress', 'court', 'department', 'agency', 'committee', 'party', 'army', 'navy', 'police', 'government', 'ministry', 'council', 'commission', 'association', 'foundation', 'technology', 'technologies', 'systems', 'airlines', 'airways', 'street', 'avenue', 'road', 'bridge', 'park', 'tower', 'building', 'mosque', 'church', 'temple', 'river', 'lake', 'mountain', 'ocean', 'sea', 'island', 'islands', 'valley', 'city', 'state', 'states', 'republic', 'kingdom', 'union', 'nations']);

const SCALE: Record<string, { mul: number; short: string; word: string }> = {
  thousand: { mul: 1e3, short: 'K', word: 'thousand' }, k: { mul: 1e3, short: 'K', word: 'thousand' },
  million: { mul: 1e6, short: 'M', word: 'million' }, m: { mul: 1e6, short: 'M', word: 'million' }, mn: { mul: 1e6, short: 'M', word: 'million' },
  billion: { mul: 1e9, short: 'B', word: 'billion' }, b: { mul: 1e9, short: 'B', word: 'billion' }, bn: { mul: 1e9, short: 'B', word: 'billion' },
  trillion: { mul: 1e12, short: 'T', word: 'trillion' }, t: { mul: 1e12, short: 'T', word: 'trillion' },
  lakh: { mul: 1e5, short: ' lakh', word: 'lakh' }, lakhs: { mul: 1e5, short: ' lakh', word: 'lakh' }, crore: { mul: 1e7, short: ' crore', word: 'crore' }, crores: { mul: 1e7, short: ' crore', word: 'crore' }
};
const CURR: Record<string, string> = { dollars: '$', dollar: '$', usd: '$', '$': '$', euros: '€', euro: '€', pounds: '£', pound: '£', rupees: 'Rs ', rupee: 'Rs ', pkr: 'Rs ', rs: 'Rs ', 'rs.': 'Rs ', yen: '¥' };
const NEG = /^(?:fell|fall|falls|falling|drop|dropped|drops|lost|lose|loses|loss|losses|plunge|plunged|plunges|sank|sink|slump|slumped|crash|crashed|decline|declined|declines|wiped|shed|cut|cuts|decrease|decreased|down|tumble|tumbled|dive|dived|slid|slide|erased|vanished)$/i;
const POS = /^(?:rose|rise|rises|rising|jump|jumped|jumps|grew|grow|grows|surge|surged|surges|gain|gained|gains|climb|climbed|climbs|increase|increased|up|soar|soared|soars|boost|boosted|doubled|tripled|added|reached|hit)$/i;

export interface Num { at: number; end: number; value: number; scale?: string; cur?: string; pct?: boolean; text: string }

export type Ent =
  | { k: 'date'; at: number; end: number; display: string; year?: number }
  | { k: 'place'; at: number; end: number; res: Resolved }
  | { k: 'person'; at: number; end: number; name: string; title?: string }
  | { k: 'quote'; at: number; end: number; text: string; by?: string }
  | { k: 'claim'; at: number; end: number; text: string }
  | { k: 'route'; at: number; end: number; from: Resolved; to: Resolved; mode: 'plane' | 'road' | 'generic' }
  | { k: 'money'; at: number; end: number; nums: Num[]; dir: 'up' | 'down' | 'none'; style: 'counter' | 'compare' | 'series'; unit: string; cur: string; speakEnd: number }
  | { k: 'list'; at: number; end: number; items: { at: number; end: number; text: string }[] }
  | { k: 'icon'; at: number; end: number; icon: string }
  | { k: 'name'; at: number; end: number; text: string; why: string };

export interface Analysis { toks: Tok[]; ents: Ent[]; sentences: { a: number; b: number }[]; review: Review[]; reversed?: boolean }

const ICONS: [RegExp, string][] = [
  [/^(?:book|books|chapter|novel|story)$/i, 'book'], [/^(?:airplane|aeroplane|plane|flight|jet|aircraft|airline)$/i, 'plane'], [/^(?:chips?|semiconductors?|gpus?|processors?)$/i, 'chip'],
  [/^(?:office|offices|headquarters|hq|building)$/i, 'office'], [/^(?:hotel|motel|resort)$/i, 'hotel'], [/^(?:nda|contract|agreement|document|documents|letter|email|emails|report|memo)$/i, 'doc'],
  [/^(?:security|guard|guards|police|spy|spies|surveillance)$/i, 'shield'], [/^(?:money|cash|billions?|millions?|dollars?|profit|profits|revenue|sales)$/i, 'coin'], [/^(?:phone|phones|mobile|smartphone|call)$/i, 'phone'],
  [/^(?:car|cars|truck|vehicle|vehicles|ev)$/i, 'car'], [/^(?:rocket|rockets|space|astronauts?|orbit|satellite)$/i, 'rocket'], [/^(?:camera|video|film|footage)$/i, 'camera'], [/^(?:globe|world|earth|planet)$/i, 'globe']
];
export const iconFor = (w: string): string | null => { for (const [re, n] of ICONS) if (re.test(w)) return n; return null; };

function parseNum(raw: string): number | null {
  const t = raw.replace(/[$€£¥,]/g, '').replace(/^Rs\.?/i, '');
  if (!/^\d+(?:\.\d+)?$/.test(t)) return null;
  return Number(t);
}

export function analyze(g: GeoData, text: string, knownPeople: string[] = []): Analysis {
  const toks = tokenizeOffsets(text);
  const review: Review[] = [];
  const ents: Ent[] = [];
  const n = toks.length;
  const used = new Array<boolean>(n).fill(false);
  const mark = (a: number, b: number) => { for (let i = a; i <= b; i++) used[i] = true; };
  const free = (a: number, b: number) => { for (let i = a; i <= b; i++) if (used[i]) return false; return true; };
  const ctxOf = (i: number) => toks.slice(Math.max(0, i - 8), Math.min(n, i + 9)).map((t) => t.w).join(' ');

  /* jumle */
  const sentences: { a: number; b: number }[] = [];
  { let a = 0; for (let i = 0; i < n; i++) { if (/[.!?…]["”’')\]]*$/.test(toks[i].raw) && !/^(?:mr|mrs|ms|dr|prof|st|vs|no|u\.s|u\.k|d\.c)\.$/i.test(toks[i].raw) || i === n - 1) { sentences.push({ a, b: i }); a = i + 1; } } }

  /* 1) quotes (asli “ ” ke andar) */
  {
    const re = /[“"]([^”"]{8,400})[”"]/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const a = toks.findIndex((t) => t.end > m!.index + 1);
      let b = a;
      for (let i = a; i < n; i++) if (toks[i].start < m.index + m[0].length - 1) b = i;
      if (a < 0 || b - a < 2) continue;
      // kis ne kaha
      let by: string | undefined;
      const after = toks.slice(b + 1, b + 7).map((t) => t.w).join(' ');
      const before = toks.slice(Math.max(0, a - 8), a).map((t) => t.w).join(' ');
      const am = /^(?:said|says|wrote|told|added|claimed|denied|tweeted|posted|stated|announced)\s+((?:[A-Z][\w.'-]+\s?){1,3})/.exec(after) || /^,?\s*(?:said|says|wrote)\s+((?:[A-Z][\w.'-]+\s?){1,3})/.exec(after);
      const bm = /((?:[A-Z][\w.'-]+\s){1,3})(?:said|says|wrote|told|added|claimed|denied|stated|posted)[, :]*$/.exec(before + ' ');
      by = (am?.[1] || bm?.[1] || '').trim() || undefined;
      ents.push({ k: 'quote', at: a, end: b, text: m[1].trim(), by });
      mark(a, b);
    }
  }

  /* 2) tareekhen */
  for (let i = 0; i < n; i++) {
    if (used[i]) continue;
    const t = toks[i];
    // [weekday] Month D[, YYYY]  /  D Month[, YYYY]
    let j = i;
    let wd: number | null = null;
    if (DAYS.includes(t.low) && t.cap) { wd = DAYS.indexOf(t.low); j = i + 1; }
    const mi = j < n ? monthIdx(toks[j].w) : -1;
    if (mi >= 0 && toks[j].cap) {
      const d = j + 1 < n && /^\d{1,2}(?:st|nd|rd|th)?$/.test(toks[j + 1].w) ? Number(toks[j + 1].w.replace(/\D/g, '')) : 0;
      const yIdx = d ? j + 2 : j + 1;
      const y = yIdx < n && /^(1[5-9]\d\d|20\d\d)$/.test(toks[yIdx].w) ? Number(toks[yIdx].w) : 0;
      if (d || y) {
        const end = y ? yIdx : j + 1;
        let disp = (d ? d + ' ' : '') + MON3[mi].toUpperCase() + (y ? ' ' + y : '');
        if (y && d) { const dt = new Date(Date.UTC(y, mi, d)); wd = dt.getUTCDay(); }
        if (wd !== null && d) disp = DAYS[wd].slice(0, 3).toUpperCase() + ' ' + disp;
        if (!y) disp = disp; // saal na ho to sirf din + mahina
        ents.push({ k: 'date', at: i, end, display: disp, year: y || undefined });
        mark(i, end); continue;
      }
    }
    if (/^\d{1,2}(?:st|nd|rd|th)?$/.test(t.w) && i + 1 < n && monthIdx(toks[i + 1].w) >= 0 && toks[i + 1].cap) {
      const d = Number(t.w.replace(/\D/g, ''));
      const m2 = monthIdx(toks[i + 1].w);
      const yOk = i + 2 < n && /^(1[5-9]\d\d|20\d\d)$/.test(toks[i + 2].w);
      const y = yOk ? Number(toks[i + 2].w) : 0;
      let disp = d + ' ' + MON3[m2].toUpperCase() + (y ? ' ' + y : '');
      if (y) disp = DAYS[new Date(Date.UTC(y, m2, d)).getUTCDay()].slice(0, 3).toUpperCase() + ' ' + disp;
      const end = yOk ? i + 2 : i + 1;
      ents.push({ k: 'date', at: i, end, display: disp, year: y || undefined });
      mark(i, end); continue;
    }
  }
  // saal (1963, 1993 – 2012, 1970s)
  for (let i = 0; i < n; i++) {
    if (used[i]) continue;
    const t = toks[i];
    const mm = /^((?:1[5-9]|20)\d\d)(s?)$/.exec(t.w);
    if (!mm) continue;
    const nx = toks[i + 1]?.low;
    if (nx && (nx in SCALE || nx in CURR || nx === 'percent' || nx === 'people' || nx === 'employees' || nx === 'units')) continue; // raqam hai saal nahi
    if (/,\d/.test(t.raw) || /[$%]/.test(t.raw)) continue;
    // "from 1993 to 2012"
    const toI = toks[i + 1]?.low === 'to' || toks[i + 1]?.low === 'until' || toks[i + 1]?.low === 'through' || toks[i + 1]?.low === 'and';
    if (toI && i + 2 < n && /^(?:1[5-9]|20)\d\d$/.test(toks[i + 2].w) && /^(?:from|between|during|in)$/i.test(toks[i - 1]?.low || '')) {
      ents.push({ k: 'date', at: i, end: i + 2, display: mm[1] + ' – ' + toks[i + 2].w, year: Number(mm[1]) });
      mark(i, i + 2); continue;
    }
    ents.push({ k: 'date', at: i, end: i, display: mm[1] + mm[2], year: Number(mm[1]) });
    mark(i, i);
  }

  /* 3) raqam / paisa / percent (+ direction) */
  const nums: Num[] = [];
  for (let i = 0; i < n; i++) {
    if (used[i]) continue;
    const t = toks[i];
    let w = t.w;
    let cur: string | undefined;
    let pct = false;
    let scale: string | undefined;
    let j = i;
    const lead = /^([$€£¥])(.+)$/.exec(w);
    if (lead) { cur = lead[1]; w = lead[2]; }
    const tail = /^(.+?)(%|[KMBT]|bn|mn)$/i.exec(w);
    let v: number | null = parseNum(w);
    if (v === null && tail && /^\d/.test(tail[1])) {
      v = parseNum(tail[1]);
      if (tail[2] === '%') pct = true; else if (v !== null) scale = SCALE[tail[2].toLowerCase()]?.word;
    }
    if (v === null) continue;
    const nx = toks[i + 1]?.low;
    if (!pct && !scale && nx && SCALE[nx]) { scale = SCALE[nx].word; j = i + 1; }
    const nx2 = toks[j + 1]?.low;
    if (!cur && nx2 && CURR[nx2]) { cur = CURR[nx2]; j = j + 1; }
    if (!pct && (nx2 === 'percent' || nx === 'percent')) { pct = true; j = Math.max(j, nx === 'percent' ? i + 1 : j + 1); }
    if (!pct && !scale && !cur && /^(?:1[5-9]|20)\d\d$/.test(t.w)) continue;
    if (!pct && !scale && !cur && v < 1 && !/\./.test(t.w)) continue;
    nums.push({ at: i, end: j, value: v, scale, cur, pct, text: toks.slice(i, j + 1).map((x) => x.w).join(' ') });
    i = j;
  }
  // numbers ko jumlon ke hisaab se group karo
  const sentOf = (i: number) => sentences.findIndex((s) => i >= s.a && i <= s.b);
  const bySent = new Map<number, Num[]>();
  for (const x of nums) { const s = sentOf(x.at); (bySent.get(s) || bySent.set(s, []).get(s)!).push(x); }
  for (const [si, list] of bySent) {
    const s = sentences[si];
    // direction: jumle mein pehle ya bad ke lafz
    const win = toks.slice(Math.max(s.a, list[0].at - 8), Math.min(s.b + 1, list[list.length - 1].end + 6));
    const dir: 'up' | 'down' | 'none' = win.some((x) => NEG.test(x.w)) ? 'down' : win.some((x) => POS.test(x.w)) ? 'up' : 'none';
    const withScale = (arr: Num[]) => { const sc = arr.find((x) => x.scale)?.scale; const cu = arr.find((x) => x.cur)?.cur; return arr.map((x) => ({ ...x, scale: x.scale || sc, cur: x.cur || cu })); };
    const sameUnit = (arr: Num[]) => arr.every((x) => (x.pct || false) === (arr[0].pct || false));
    if (list.length >= 3 && sameUnit(list) && list.every((x, k2) => k2 === 0 || x.at - list[k2 - 1].end <= 3)) {
      const ar = withScale(list);
      ents.push({ k: 'money', at: ar[0].at, end: ar[ar.length - 1].end, nums: ar, dir, style: 'series', unit: ar[0].pct ? '%' : ar[0].scale || '', cur: ar[0].cur || '', speakEnd: ar[ar.length - 1].end });
      mark(ar[0].at, ar[ar.length - 1].end);
    } else if (list.length >= 2 && sameUnit(list.slice(0, 2)) && (/^(?:to|from|and|vs|versus|→|-|–)$/i.test(toks[list[0].end + 1]?.low || '') || list[1].at - list[0].end <= 2)) {
      const ar = withScale(list.slice(0, 2));
      let d2 = dir;
      if (d2 === 'none') d2 = ar[1].value > ar[0].value ? 'up' : ar[1].value < ar[0].value ? 'down' : 'none';
      // "from 12 to 8" — pehla purani qeemat
      ents.push({ k: 'money', at: ar[0].at, end: ar[1].end, nums: ar, dir: d2, style: 'compare', unit: ar[0].pct ? '%' : ar[0].scale || '', cur: ar[0].cur || '', speakEnd: ar[1].end });
      mark(ar[0].at, ar[1].end);
      for (const extra of list.slice(2)) if (extra.scale || extra.cur || extra.pct) { ents.push({ k: 'money', at: extra.at, end: extra.end, nums: [extra], dir, style: 'counter', unit: extra.pct ? '%' : extra.scale || '', cur: extra.cur || '', speakEnd: extra.end }); mark(extra.at, extra.end); }
    } else {
      for (const x of list) {
        if (!(x.scale || x.cur || x.pct) && x.value < 100 && list.length > 1) continue; // sada chhota number — graph nahi
        ents.push({ k: 'money', at: x.at, end: x.end, nums: [x], dir, style: 'counter', unit: x.pct ? '%' : x.scale || '', cur: x.cur || '', speakEnd: x.end });
        mark(x.at, x.end);
      }
    }
  }

  /* 4) daawa / inkaar (lafz asli narration se jyon ke tyon) */
  {
    const pats: RegExp[] = [
      /\b(?:is |are |was |were )?not (?:related|connected|true|proven|confirmed|charged|accused|linked)\b(?: [a-z]+){0,2}/gi,
      /\b(?:no one|nobody|no-one) (?:has been |was |is |had been )?(?:charged|arrested|accused|convicted|found|indicted)\b/gi,
      /\b(?:denied|denies|denying|dismissed it as|called it)(?: [a-z“"]+){0,3}\b/gi,
      /\b(?:allegedly|alleged|unproven|unconfirmed|baseless|debunked|a smear|a hoax|rumou?rs?)\b/gi
    ];
    for (const re of pats) {
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) {
        const a = toks.findIndex((t) => t.end > m!.index);
        let b = a;
        for (let i = Math.max(a, 0); i < n; i++) if (toks[i].start < m.index + m[0].length) b = i;
        if (a < 0 || !free(a, b)) continue;
        if (b - a > 5) b = a + 4;
        ents.push({ k: 'claim', at: a, end: b, text: toks.slice(a, b + 1).map((t) => t.w).join(' ').replace(/^(?:is |are |was |were )/i, '').replace(/^(?:called it|dismissed it as)\s+/i, '') });
        mark(a, b);
      }
    }
  }

  /* 5) jagahen */
  const places: { at: number; end: number; res: Resolved }[] = [];
  for (let i = 0; i < n; i++) {
    if (used[i]) continue;
    for (let len = 4; len >= 1; len--) {
      if (i + len > n) continue;
      const seg = toks.slice(i, i + len);
      const rawU = seg.map((t) => t.w).join(' ');
      if (!seg[0].cap && !/^(?:us|uk|uae|usa|dc)$/i.test(rawU)) continue;
      if (len === 1 && /^(?:us|dc|la|sf)$/i.test(rawU) && rawU !== rawU.toUpperCase()) continue;
      if (len === 1 && /^(?:la|sf|dc|the)$/i.test(rawU)) continue;
      const withThe = i > 0 && toks[i - 1].low === 'the' ? rawU : rawU;
      const r = resolveName(g, withThe, ctxOf(i));
      if (r && free(i, i + len - 1)) {
        // "Washington" ke baad Capitol/State jaise lafz
        let end = i + len - 1;
        if (r.name.startsWith('Washington') && toks[end + 1]?.low === 'state') { const r2 = resolveName(g, 'washington state', ''); if (r2) { places.push({ at: i, end: end + 1, res: r2 }); mark(i, end + 1); break; } }
        // "Georgia" jaise lafz agar shaks ke naam ka hissa hon (e.g. "Georgia Smith") to chhodo
        if (len === 1 && toks[i + 1]?.cap && !/[.,;:!?]$/.test(toks[i].raw) && toks[i + 1] && !resolveName(g, toks[i + 1].w, '') && !STOP_FIRST.has(toks[i + 1].low) && /^(?:washington|jordan|chad|georgia|paris|victoria|florence|sydney|austin|jackson|lincoln|kennedy)$/i.test(rawU)) continue;
        places.push({ at: i, end, res: r });
        mark(i, end);
        break;
      }
    }
  }
  for (const p of places) ents.push({ k: 'place', at: p.at, end: p.end, res: p.res });
  for (const p of places) if (p.res.ambiguous) review.push({ level: 'warn', msg: `"${toks[p.at].w}" ka matlab confirm karein: ${p.res.ambiguous}. Abhi default wali jagah lagi hai.`, ref: 'place:' + p.res.name });

  /* 6) safar: "from X to Y" */
  {
    const pl = [...places].sort((a, b) => a.at - b.at);
    for (let k2 = 0; k2 + 1 < pl.length; k2++) {
      const a = pl[k2], b = pl[k2 + 1];
      const between = toks.slice(a.end + 1, b.at).map((t) => t.low).join(' ');
      const pre = toks.slice(Math.max(0, a.at - 8), a.at).map((t) => t.low);
      const sameSent = sentOf(a.at) === sentOf(b.at);
      const travel = /(?:^| )(?:to|toward|towards|into|→)(?: |$)/.test(between) || /^(?:and then to|then to)/.test(between) || (/(?:^| )for(?: |$)/.test(between) && /(?:took|off|headed|bound|left|departed|flight|flew|fly|leaves|leave)/.test(between + ' ' + pre.join(' ')));
      const verb = [...pre, ...toks.slice(a.end + 1, b.at).map((t) => t.low)].some((w) => /^(?:flew|fly|flying|flight|flights|plane|airplane|aeroplane|jet|journey|journeyed|travel|traveled|travelled|travels|trip|moved|move|drove|drive|route|shipped|ship|sailed|carried|took|take|headed|heading|relocated|migrated|connecting|connect|from)$/.test(w));
      if (sameSent && travel && verb && between.split(' ').length <= 6 && a.res.place.name !== b.res.place.name) {
        const win = toks.slice(Math.max(0, a.at - 8), b.end + 6).map((t) => t.low);
        const mode = win.some((w) => /^(?:plane|airplane|aeroplane|flew|fly|flying|flight|jet|aircraft|airline|sky)$/.test(w)) ? 'plane' : win.some((w) => /^(?:drove|drive|road|truck|car|highway)$/.test(w)) ? 'road' : 'generic';
        ents.push({ k: 'route', at: a.at, end: b.end, from: a.res, to: b.res, mode });
        k2++;
      }
    }
  }

  /* 7) logon ke naam */
  const placeAt = new Set(places.flatMap((p) => { const r: number[] = []; for (let i = p.at; i <= p.end; i++) r.push(i); return r; }));
  for (let i = 0; i < n; i++) {
    if (used[i] || placeAt.has(i)) continue;
    const t = toks[i];
    if (!t.cap || STOP_FIRST.has(t.low) || NOT_NAME.has(t.low) || TITLE_WORDS.has(t.low)) continue;
    const sentStart = sentences.some((s) => s.a === i);
    // jaise "Elon Musk" ya "Jensen Huang" (2–3 capital lafz)
    let j = i;
    while (j + 1 < n && j - i < 2 && toks[j + 1].cap && !used[j + 1] && !placeAt.has(j + 1) && !NOT_NAME.has(toks[j + 1].low) && !STOP_FIRST.has(toks[j + 1].low) && !TITLE_WORDS.has(toks[j + 1].low) && !/[.,;:!?]["”’]?$/.test(toks[j].raw)) j++;
    const name = toks.slice(i, j + 1).map((x) => x.w).join(' ');
    const known = knownPeople.some((p) => p.toLowerCase() === name.toLowerCase());
    const prevTitle = i > 0 && TITLE_WORDS.has(toks[i - 1].low);
    if (j > i || known || prevTitle) {
      if (j === i && sentStart && !known && !prevTitle) continue;
      if (/^[A-Z]{2,}$/.test(name)) continue; // NASA, NDA …
      let title: string | undefined;
      if (prevTitle) { let k3 = i - 1; while (k3 > 0 && TITLE_WORDS.has(toks[k3 - 1].low)) k3--; title = toks.slice(k3, i).map((x) => x.w).join(' '); }
      ents.push({ k: 'person', at: i, end: j, name, title });
      mark(i, j);
      i = j;
    }
  }

  /* 8) list: "a, b and c" (chhote tukde, jagah / raqam nahi) */
  for (const s of sentences) {
    const raw = text.slice(toks[s.a].start, toks[s.b].end);
    if ((raw.match(/,/g) || []).length < 2) continue;
    const parts: { a: number; b: number }[] = [];
    let a = s.a;
    for (let i = s.a; i <= s.b; i++) {
      const end = /[,;]$/.test(toks[i].raw) || i === s.b;
      if (end) { parts.push({ a, b: i }); a = i + 1; }
    }
    // "x and y" wale hisse todo (har hissa)
    for (let pi = 0; pi < parts.length; pi++) {
      const pp = parts[pi];
      const andAt = toks.slice(pp.a, pp.b + 1).findIndex((t) => t.low === 'and');
      if (andAt > 0 && andAt <= 3 && pp.b - pp.a - andAt <= 3) { parts.splice(pi, 1, { a: pp.a, b: pp.a + andAt - 1 }, { a: pp.a + andAt + 1, b: pp.b }); pi++; }
    }
    // pehle hisse se "It started with …" jaisa shuruati fiqra hata do
    const first = parts[0];
    const lead = toks.slice(first.a, first.b + 1).map((t) => t.low);
    let cut = -1;
    lead.forEach((w, idx) => { if (/^(?:with|including|include|includes|of|had|has|were|was|are|is|by|:|like|such)$/.test(w)) cut = idx; });
    if (cut >= 0 && cut < lead.length - 1) first.a += cut + 1;
    const items = parts.filter((p) => p.b >= p.a && p.b - p.a <= 3);
    const okItem = (p: { a: number; b: number }) => { const r = toks.slice(p.a, p.b + 1).map((t) => t.w).join(' '); return !used[p.a] && !resolveName(g, r, '') && !/\d/.test(r); };
    if (items.length >= 3 && items.length === parts.length && items.every(okItem)) {
      ents.push({ k: 'list', at: items[0].a, end: items[items.length - 1].b, items: items.map((p) => ({ at: p.a, end: p.b, text: toks.slice(p.a, p.b + 1).map((t) => t.w).join(' ').replace(/^(?:and|a|an|the) /i, '') })) });
      for (const p of items) mark(p.a, p.b);
    }
  }

  /* 9) icons (kitab, jahaz, chip …) — sirf jab koi aur cheez mojood na ho */
  for (let i = 0; i < n; i++) {
    const ic = iconFor(toks[i].w);
    if (ic) ents.push({ k: 'icon', at: i, end: i, icon: ic });
  }

  ents.sort((a, b) => a.at - b.at || a.end - b.end);
  void STATE_LIST;
  return { toks, ents, sentences, review };
}

export function fmtValue(v: number, o: { scale?: string; cur?: string; pct?: boolean }, forceSign?: '-' | '+' | ''): string {
  const sc = o.scale ? Object.values(SCALE).find((s) => s.word === o.scale)?.short || '' : '';
  const dec = Math.abs(v) < 10 && v % 1 !== 0 ? 1 : 0;
  const body = Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: v % 1 === 0 ? 0 : Math.max(dec, 2) });
  return (forceSign ?? (v < 0 ? '-' : '')) + (o.cur || '') + body + (o.pct ? '%' : sc);
}
