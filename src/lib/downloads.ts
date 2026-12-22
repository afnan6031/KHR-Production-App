/**
 * v24: Download tracker — har download ki live halat: kitne MB hui, kul kitne MB, speed (MB/s), kitna waqt baqi.
 * `downloadMediaUrl` (files.ts) khud is mein register hota hai, is liye app ka har download tray mein nazar aata hai.
 */
import { useEffect, useState } from 'react';

export interface DlItem {
  id: string;
  name: string;
  loaded: number;
  total: number; // 0 = maloom nahi
  speed: number; // bytes / second
  status: 'run' | 'done' | 'err';
  msg?: string;
  from: 'net' | 'cache';
}

let items: DlItem[] = [];
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const patch = (id: string, p: Partial<DlItem>) => { items = items.map((x) => (x.id === id ? { ...x, ...p } : x)); emit(); };
const remove = (id: string) => { items = items.filter((x) => x.id !== id); emit(); };

export interface DlTracker {
  id: string;
  signal: AbortSignal;
  update: (loaded: number, total: number) => void;
  fromCache: () => void;
  done: (msg: string) => void;
  fail: (msg: string) => void;
}

const ctls = new Map<string, AbortController>();

export function trackDownload(name: string): DlTracker {
  const id = Math.random().toString(36).slice(2);
  const ctl = new AbortController();
  ctls.set(id, ctl);
  items = [...items, { id, name, loaded: 0, total: 0, speed: 0, status: 'run', from: 'net' }];
  emit();
  let lastT = performance.now();
  let lastL = 0;
  let speed = 0;
  let lastEmit = 0;
  const finish = (st: 'done' | 'err', msg: string, wait: number) => {
    ctls.delete(id);
    patch(id, { status: st, msg, speed: 0 });
    window.setTimeout(() => remove(id), wait);
  };
  return {
    id,
    signal: ctl.signal,
    update(loaded, total) {
      const now = performance.now();
      const dt = now - lastT;
      if (dt >= 400) {
        const inst = ((loaded - lastL) / dt) * 1000;
        speed = speed ? speed * 0.6 + inst * 0.4 : inst; // halka smooth
        lastT = now;
        lastL = loaded;
      }
      if (now - lastEmit < 120 && loaded < total) return; // UI ko baar baar na chhero
      lastEmit = now;
      patch(id, { loaded, total, speed });
    },
    fromCache() { patch(id, { from: 'cache' }); },
    done(msg) { finish('done', msg, 3500); },
    fail(msg) { finish('err', msg, 6000); }
  };
}

export function cancelDownload(id: string) {
  ctls.get(id)?.abort();
}
export function dismissDownload(id: string) {
  remove(id);
}

export function useDownloads(): DlItem[] {
  const [, bump] = useState(0);
  useEffect(() => {
    const f = () => bump((x) => x + 1);
    subs.add(f);
    return () => { subs.delete(f); };
  }, []);
  return items;
}

/* ---------- dikhane ke liye text ---------- */
export const fmtBytes = (n: number): string => {
  if (n < 1024 * 1024) return Math.max(0.1, n / 1024).toFixed(0) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / 1048576).toFixed(1) + ' MB';
  return (n / 1073741824).toFixed(2) + ' GB';
};
export const fmtSpeed = (bps: number): string => (bps >= 1048576 ? (bps / 1048576).toFixed(1) + ' MB/s' : Math.max(0, bps / 1024).toFixed(0) + ' KB/s');
export function fmtEta(it: DlItem): string {
  if (!it.total || it.speed < 1024) return '';
  const s = Math.max(0, Math.round((it.total - it.loaded) / it.speed));
  return s >= 60 ? Math.floor(s / 60) + ' min ' + (s % 60) + ' s' : s + ' s';
}
