/**
 * v24: Download ka hisaab — kitne MB, kitni raftar, kitna waqt baqi.
 * downloadMediaUrl() har download yahan darj karta hai; DownloadTray usay screen par dikhata hai.
 */
import { useSyncExternalStore } from 'react';

export interface DlTask {
  id: string;
  name: string;
  loaded: number;
  /** 0 = size maloom nahi */
  total: number;
  /** bytes / second */
  speed: number;
  state: 'run' | 'save' | 'done' | 'err' | 'cancel';
  msg?: string;
  fromCache?: boolean;
  startedAt: number;
}

let tasks: DlTask[] = [];
const ctls = new Map<string, AbortController>();
const subs = new Set<() => void>();
const emit = () => { tasks = [...tasks]; subs.forEach((f) => f()); };

export function useDownloads(): DlTask[] {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => tasks);
}

export function startTask(name: string): { task: DlTask; signal: AbortSignal } {
  const ctl = new AbortController();
  const task: DlTask = { id: Math.random().toString(36).slice(2), name, loaded: 0, total: 0, speed: 0, state: 'run', startedAt: Date.now() };
  ctls.set(task.id, ctl);
  tasks = [task, ...tasks].slice(0, 6);
  emit();
  return { task, signal: ctl.signal };
}

/** raftar: pichle ~2 second ka average */
const samples = new Map<string, { t: number; b: number }[]>();
export function progress(task: DlTask, loaded: number, total: number) {
  const now = performance.now();
  const s = samples.get(task.id) || [];
  s.push({ t: now, b: loaded });
  while (s.length > 2 && now - s[0].t > 2000) s.shift();
  samples.set(task.id, s);
  const first = s[0];
  const dt = (now - first.t) / 1000;
  task.loaded = loaded;
  if (total > 0) task.total = total;
  task.speed = dt > 0.25 ? (loaded - first.b) / dt : task.speed;
  emit();
}

export function finish(task: DlTask, state: 'done' | 'err' | 'cancel', msg?: string) {
  task.state = state;
  task.msg = msg;
  task.speed = 0;
  ctls.delete(task.id);
  samples.delete(task.id);
  emit();
  window.setTimeout(() => dismiss(task.id), state === 'err' ? 12000 : 5000);
}
export function setSaving(task: DlTask) { task.state = 'save'; emit(); }
export function dismiss(id: string) { tasks = tasks.filter((t) => t.id !== id); emit(); }
export function cancelTask(id: string) { ctls.get(id)?.abort(); }
