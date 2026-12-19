/**
 * v24: Script ko saaf karna — bolne wali narration alag, directions (VISUALS, Scene ranges, resolution, FPS …) alag.
 * KHR Gen ki sab se bari galti yehi thi ke directions bhi awaaz mein parh di jati thin. Yahan directions kabhi nahi bolti.
 */
import type { Review } from './types';

export interface TimedScene { n: number; t0: number; t1: number; visual: string; voice?: string }
export interface ChapterMark { atWord: number; title: string; sub?: string }
export interface ParsedScript {
  narration: string;
  chapters: ChapterMark[];
  directions: string[];
  scenes: TimedScene[];
  /** maangi hui lambai (seconds); 0 = awaaz ki lambai ke mutabiq */
  targetSeconds: number;
  spec: { width?: number; height?: number; fps?: number; aspect?: '16:9' | '9:16' | '1:1' };
  review: Review[];
}

const VOICE_LABEL = /^(?:english\s+|urdu\s+|roman\s+urdu\s+)?(?:voice[\s-]?over(?:\s+script)?|narration(?:\s+script)?|narrator|spoken\s+(?:text|words|script)|vo|script|transcript)$/i;
const DIR_LABEL = /^(?:original\s+)?(?:visuals?(?:\s+(?:and|&)\s+(?:editing|production|sound))?(?:\s+(?:requirements|instructions|notes|directions))?|editing(?:\s+(?:requirements|instructions|notes))?|production(?:\s+notes)?|music|sound(?:\s+design)?|sfx|scene\s+directions?|directions?|instructions|requirements|quality(?:\s+requirements)?|captions?|b[\s-]?roll)$/i;
/** ye sirf tab label mane jate hain jab line mein akela likha ho (warna narration ka hissa ho sakte hain) */
const WEAK_DIR_LABEL = /^(?:style|metadata|source\s+quotations?|notes?|title|chapter\s+titles?|format|output)$/i;

const DIRECTION_LINE = /^\s*(?:[-*•]\s*|\d+[.)]\s*)?(?:show|display|animate|zoom|fade|transition|add|use|create|make|generate|reveal|highlight|mark|fly|pan|cut\s+to|insert|overlay|include|keep|play|apply|render|export|set|start|end|open|close|draw|place|put|slide|swipe|flash|ensure|avoid|no\b|don'?t)\b/i;
const SPEC_LINE = /^\s*(?:create|make|generate|produce|build)\b.{0,160}\b(?:video|documentary|animation|clip|short|reel)\b/i;

const clean = (s: string) => s.replace(/\r/g, '').replace(/\*\*|__/g, '').replace(/[\u200b\u200e\u200f\ufeff]/g, '');

function parseSpec(text: string): ParsedScript['spec'] & { seconds: number } {
  const out: ParsedScript['spec'] & { seconds: number } = { seconds: 0 };
  const sec = /\b(\d+(?:\.\d+)?)\s*[- ]?\s*(?:seconds?|secs?)\b/i.exec(text);
  const min = /\b(\d+(?:\.\d+)?)\s*[- ]?\s*(?:minutes?|mins?)\b/i.exec(text);
  if (sec) out.seconds = Number(sec[1]);
  else if (min) out.seconds = Number(min[1]) * 60;
  const res = /\b(\d{3,4})\s*[x×*]\s*(\d{3,4})\b/i.exec(text);
  if (res) { out.width = Number(res[1]); out.height = Number(res[2]); }
  const fps = /\b(\d{2})\s*(?:fps|frames per second)\b/i.exec(text);
  if (fps) out.fps = Number(fps[1]);
  if (/\b9\s*:\s*16\b|\bvertical\b|\bshorts?\b|\breels?\b|\btiktok\b/i.test(text)) out.aspect = '9:16';
  else if (/\b16\s*:\s*9\b|\bwidescreen\b|\blandscape\b/i.test(text)) out.aspect = '16:9';
  else if (/\b1\s*:\s*1\b|\bsquare\b/i.test(text)) out.aspect = '1:1';
  return out;
}

const mmss = (m: string, s: string) => 60 * Number(m) + Number(s);

/** tokens: awaaz mein jo lafz bole jayenge */
export function tokenize(text: string): string[] {
  return text.replace(/[—–]/g, ' — ').split(/\s+/).filter((w) => w && w !== '—' && /[\p{L}\p{N}$%€£₨]/u.test(w));
}

export function parseScript(raw: string): ParsedScript {
  const review: Review[] = [];
  const text = clean(raw).trim();
  const lines = text.split('\n');
  const directions: string[] = [];
  const scenes: TimedScene[] = [];

  /* 1) label wale blocks */
  type Block = { label: string; kind: 'voice' | 'dir' | 'free'; lines: string[]; startLine: number };
  const blocks: Block[] = [];
  let cur: Block = { label: '', kind: 'free', lines: [], startLine: 0 };
  const labelRe = /^\s*(?:#+\s*)?([A-Za-z][A-Za-z &/-]{1,48}?)\s*:\s*(.*)$/;
  const labelOnly = /^\s*(?:#+\s*)?([A-Za-z][A-Za-z &/-]{1,48}?)\s*:?\s*$/;
  lines.forEach((ln, i) => {
    const m = labelRe.exec(ln);
    const lo = labelOnly.exec(ln);
    let labelText = '';
    let rest = '';
    let kind: 'voice' | 'dir' | '' = '';
    if (m) {
      const t = m[1].trim();
      if (VOICE_LABEL.test(t)) { kind = 'voice'; labelText = t; rest = m[2]; }
      else if (DIR_LABEL.test(t)) { kind = 'dir'; labelText = t; rest = m[2]; }
      else if (WEAK_DIR_LABEL.test(t) && !m[2].trim()) { kind = 'dir'; labelText = t; }
    }
    if (!kind && lo && ln.trim().length < 60) {
      const t = lo[1].trim();
      if (VOICE_LABEL.test(t) && /voice[\s-]?over|narration|narrator/i.test(t)) { kind = 'voice'; labelText = t; }
      else if (DIR_LABEL.test(t) || WEAK_DIR_LABEL.test(t)) { kind = 'dir'; labelText = t; }
    }
    if (kind) {
      blocks.push(cur);
      cur = { label: labelText, kind, lines: rest.trim() ? [rest] : [], startLine: i };
    } else cur.lines.push(ln);
  });
  blocks.push(cur);

  const voiceBlocks = blocks.filter((b) => b.kind === 'voice' && b.lines.join('').trim());
  const spec = parseSpec(text);
  let narrationLines: string[] = [];
  let baseLine = 0;

  if (voiceBlocks.length) {
    if (voiceBlocks.length > 1) review.push({ level: 'info', msg: voiceBlocks.length + ' VOICEOVER blocks mile — sab ek narration mein jod diye gaye.' });
    narrationLines = voiceBlocks.flatMap((b) => b.lines);
    baseLine = voiceBlocks[0].startLine;
    for (const b of blocks) if (b.kind === 'dir') directions.push(...b.lines.filter((l) => l.trim()));
    // label ke baghair shuruaati lines (jaise "Create a 30-second video…") direction hain
    const free = blocks.filter((b) => b.kind === 'free').flatMap((b) => b.lines).filter((l) => l.trim());
    directions.push(...free);
  } else {
    // koi VOICEOVER label nahi: free text mein se directions chhaanto
    const free = blocks.flatMap((b) => (b.kind === 'dir' ? (directions.push(...b.lines.filter((l) => l.trim())), []) : b.lines));
    const hasScenes = free.some((l) => /^\s*(?:#+\s*)?scene\s+\d+/i.test(l));
    const keep: string[] = [];
    let skipSceneBody = false;
    for (const ln of free) {
      if (/^\s*(?:#+\s*)?scene\s+\d+/i.test(ln)) { skipSceneBody = true; directions.push(ln); continue; }
      if (skipSceneBody) { if (!ln.trim()) { skipSceneBody = false; } directions.push(ln); continue; }
      if (SPEC_LINE.test(ln) || (hasScenes && DIRECTION_LINE.test(ln))) { directions.push(ln); continue; }
      keep.push(ln);
    }
    narrationLines = keep;
    if (directions.length && !hasScenes && narrationLines.join('').trim() && directions.some((d) => SPEC_LINE.test(d))) {
      review.push({ level: 'warn', msg: 'Script mein alag VOICEOVER: label nahi mila. Pehli "Create a … video" wali lines directions maani gayin. Behtar hai: VOICEOVER: likh kar bolne wala hissa alag karein.' });
    }
  }

  /* 2) timed scenes (Scene 1 — 00:00–00:05) */
  const sceneSrc = [...directions, ...(voiceBlocks.length ? [] : [])];
  {
    const all = text.split('\n');
    const head = /^\s*(?:#+\s*)?scene\s+(\d+)\s*[:—–-]*\s*(\d{1,3}):(\d\d)\s*[-–—to]+\s*(\d{1,3}):(\d\d)\s*[:—–-]*\s*(.*)$/i;
    let curScene: TimedScene | null = null;
    for (const ln of all) {
      const h = head.exec(ln);
      if (h) {
        curScene = { n: Number(h[1]), t0: mmss(h[2], h[3]), t1: mmss(h[4], h[5]), visual: (h[6] || '').trim() };
        scenes.push(curScene);
        continue;
      }
      if (curScene) {
        if (/^\s*(?:english\s+)?voice[\s-]?over\s*:|^\s*narration\s*:|^\s*vo\s*:/i.test(ln) && !voiceBlocks.length) { curScene.voice = ln.replace(/^[^:]*:\s*/, '').trim(); continue; }
        const lm = labelRe.exec(ln) || labelOnly.exec(ln);
        if (lm && ln.trim().length < 60 && (VOICE_LABEL.test(lm[1].trim()) || DIR_LABEL.test(lm[1].trim()) || WEAK_DIR_LABEL.test(lm[1].trim()))) { curScene = null; continue; }
        if (ln.trim()) curScene.visual = (curScene.visual ? curScene.visual + ' ' : '') + ln.trim();
      }
    }
    void sceneSrc;
  }
  if (scenes.length) {
    let last = 0;
    scenes.forEach((s, i) => {
      if (s.n !== i + 1 || s.t0 !== last || s.t1 <= s.t0) review.push({ level: 'warn', msg: `Scene ${i + 1} ki range check karein (00:00 se barabar, bina gap ke honi chahiye).`, ref: 'scene' + (i + 1) });
      last = s.t1;
    });
    if (!voiceBlocks.length && scenes.every((s) => s.voice)) narrationLines = scenes.map((s) => s.voice!);
  }

  /* 3) narration saaf karna: headings, [brackets], quotes */
  const words: string[] = [];
  const outLines: string[] = [];
  let wordCount = 0;
  const chapters: ChapterMark[] = [];
  const nl = narrationLines.join('\n').replace(/^\s*[“"]/, '').replace(/[”"]\s*$/, '');
  for (const ln0 of nl.split('\n')) {
    let ln = ln0;
    const hm = /^\s*#{1,4}\s+(.+?)\s*$/.exec(ln);
    const cm = /^\s*[\[(]?\s*(?:chapter|title|chapter title|section)\s*[:\-–—]\s*(.+?)\s*[\])]?\s*$/i.exec(ln);
    if (hm || cm) {
      const t = (hm ? hm[1] : cm![1]).trim();
      const [title, sub] = t.split(/\s+[|·]\s+/);
      chapters.push({ atWord: wordCount, title, sub });
      continue;
    }
    if (/^\s*\[[^\]]*\]\s*$/.test(ln)) { directions.push(ln); continue; } // [pause], [SFX: ...]
    ln = ln.replace(/\[[^\]]*\]/g, ' ');
    if (!voiceBlocks.length && DIRECTION_LINE.test(ln) && /\b(map|graph|chart|text|title|zoom|transition|footage|b-roll|animation|music|sfx|sound|camera|screen|frame)\b/i.test(ln)) { directions.push(ln); continue; }
    if (!ln.trim()) { outLines.push(''); continue; }
    outLines.push(ln.trim());
    const tk = tokenize(ln);
    words.push(...tk);
    wordCount += tk.length;
  }
  const narration = outLines.join('\n').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

  /* 4) dobara jaanch */
  if (!narration) review.push({ level: 'error', msg: 'Bolne ke liye koi narration nahi mili. "VOICEOVER:" ke baad apna script likhein.' });
  const leaked = narration.split('\n').filter((l) => DIRECTION_LINE.test(l) && /\b(map|graph|chart|zoom|transition|footage|animation|camera)\b/i.test(l));
  if (leaked.length) review.push({ level: 'warn', msg: 'Narration mein ' + leaked.length + ' line directions jaisi lagti hai ("' + leaked[0].slice(0, 50) + '…"). Agar ye bolni nahi, to VISUALS: ke neeche likhein.' });
  if (/\b\d{3,4}\s*[x×]\s*\d{3,4}\b|\b\d{2}\s*fps\b/i.test(narration)) review.push({ level: 'warn', msg: 'Narration mein resolution / FPS likha hai — kya ye bolna hai? Directions VISUALS: mein rakhein.' });

  const target = scenes.length ? scenes[scenes.length - 1].t1 : spec.seconds;
  void baseLine;
  return { narration, chapters, directions: directions.filter((d) => d.trim()), scenes, targetSeconds: target || 0, spec: { width: spec.width, height: spec.height, fps: spec.fps, aspect: spec.aspect }, review };
}
