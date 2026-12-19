/**
 * v24: Video Studio ka data model.
 * Plan = script + awaaz ke word-timings se bani poori video ki tarteeb (scenes, camera, layers, sounds).
 * Plan sirf JSON hai (bohat chhota) — isi ko preview aur export dono draw karte hain, isliye dono hamesha barabar dikhte hain.
 */
export type Palette = 'blue' | 'red' | 'archive' | 'night';
export type Ease = 'linear' | 'in' | 'out' | 'inout';

export interface Word { i: number; w: string; t: number; end: number }

export interface CamKey { t: number; lon: number; lat: number; vspan: number; ease?: Ease }

export interface Scene {
  id: string;
  t0: number;
  t1: number;
  palette: Palette;
  /** terrain map ya sada dark background */
  bg: 'map' | 'dark' | 'paper';
  title?: string;
  /** camera keyframes (poori video ke time mein) */
  cam: CamKey[];
}

export interface Place { name: string; lon: number; lat: number; kind: 'country' | 'state' | 'city' | 'landmark' | 'org' | 'region'; /** atlas ka asli naam (camera / border ke liye) */ geoName?: string }

export type Layer =
  | { kind: 'date'; id: string; t0: number; t1: number; text: string }
  | { kind: 'region'; id: string; t0: number; t1: number; geo: { type: 'country' | 'state'; name: string }; color: string; label?: string }
  | { kind: 'pin'; id: string; t0: number; t1: number; lon: number; lat: number; label: string; sub?: string; ring?: boolean; color?: string }
  | { kind: 'route'; id: string; t0: number; t1: number; from: Place; to: Place; plane: boolean; color?: string }
  | { kind: 'person'; id: string; t0: number; t1: number; name: string; role?: string; asset?: string; lon?: number; lat?: number; pos?: { x: number; y: number } }
  | { kind: 'photo'; id: string; t0: number; t1: number; caption: string; credit?: string; asset?: string; icon?: string; pos: { x: number; y: number }; tilt?: number; size?: number; tape?: boolean }
  | { kind: 'quote'; id: string; t0: number; t1: number; text: string; by?: string; style: 'email' | 'paper' | 'plain'; source?: string; times?: number[] }
  | { kind: 'stamp'; id: string; t0: number; t1: number; text: string; sub?: string; color: 'red' | 'blue' | 'gold' | 'white'; pos: { x: number; y: number }; tilt?: number }
  | { kind: 'headline'; id: string; t0: number; t1: number; text: string; sub?: string; color?: 'gold' | 'white' | 'red' }
  | { kind: 'graph'; id: string; t0: number; t1: number; style: 'bars' | 'line' | 'counter'; title?: string; unit: string; currency?: string; items: { label: string; value: number; t: number }[]; negative?: boolean; sign?: '-' | '+' | ''; ticker?: string; text?: string }
  | { kind: 'key'; id: string; t0: number; t1: number; text: string; color?: 'white' | 'gold' | 'red' | 'green' | 'orange'; pos?: { x: number; y: number }; size?: number }
  | { kind: 'list'; id: string; t0: number; t1: number; items: { text: string; t: number; color: string; icon?: string }[]; pos?: { x: number; y: number } }
  | { kind: 'chapter'; id: string; t0: number; t1: number; kicker?: string; title: string; sub?: string }
  | { kind: 'title'; id: string; t0: number; t1: number; text: string; sub?: string }
  | { kind: 'image'; id: string; t0: number; t1: number; asset: string; fit: 'cover' | 'contain'; motion: 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right' | 'none'; caption?: string }
  | { kind: 'clip'; id: string; t0: number; t1: number; asset: string; srcStart: number; crop: 'cover' | 'contain'; focus?: number }
  | { kind: 'timeline'; id: string; t0: number; t1: number; items: { text: string; t: number }[]; title?: string }
  | { kind: 'flag'; id: string; t0: number; t1: number; country: string; caption?: string }
  | { kind: 'caption'; id: string; t0: number; t1: number; mode: 'words' | 'phrase' };

export type Cue = { t: number; kind: 'whoosh' | 'tick' | 'impact' | 'paper' | 'pop' | 'riser'; gain?: number };

export interface Review {
  level: 'info' | 'warn' | 'error';
  msg: string;
  /** kis cheez ke baare mein (portrait chahiye, graph check karein …) */
  ref?: string;
}

export interface PlanOptions {
  fps: number;
  /** 16:9 ya 9:16 */
  aspect: '16:9' | '9:16';
  width: number;
  height: number;
  sfx: boolean;
  music: boolean;
  graphs: boolean;
  broll: boolean;
  captions: 'off' | 'words' | 'phrase';
  palette: 'auto' | Palette;
  /** corner date, key phrases, pins, etc. */
  density: 'calm' | 'normal' | 'rich';
}

export interface Plan {
  v: 1;
  title: string;
  mode: 'script' | 'voice' | 'image' | 'shorts';
  duration: number;
  options: PlanOptions;
  narration: string;
  words: Word[];
  scenes: Scene[];
  layers: Layer[];
  cues: Cue[];
  review: Review[];
  /** asset id → { name, kind, credit } (asli bytes plan ke saath nahi, alag store mein) */
  assets: Record<string, { name: string; kind: 'image' | 'video' | 'audio'; credit?: string; source?: string }>;
}

export const DEFAULT_OPTIONS: PlanOptions = {
  fps: 30, aspect: '16:9', width: 1280, height: 720,
  sfx: true, music: false, graphs: true, broll: true, captions: 'off', palette: 'auto', density: 'normal'
};
