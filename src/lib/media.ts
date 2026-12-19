/**
 * v24: Media ki offline copy (is device ki storage mein).
 * - Jo image / audio / file ek baar khul chuki ya download ho chuki, uski copy IndexedDB mein save hoti hai.
 * - Agli baar internet ho ya na ho, wahi copy dikhti hai.
 * - Supabase par kuch nahi jata — ye sirf is device ka apna cache hai.
 * - Jagah bharne par sab se purani (kam istemal hui) copies khud hat jati hain (LRU).
 */
import { Capacitor } from '@capacitor/core';

const DB = 'khr-media';
const BLOBS = 'blobs';
const META = 'meta';

/** kul jagah (bytes): PC par 1 GB, phone par 300 MB */
export const MEDIA_CAP = Capacitor.isNativePlatform() ? 300 * 1024 * 1024 : 1024 * 1024 * 1024;
/** ek file ki hadd: is se bari file cache nahi hoti */
export const MEDIA_ITEM_MAX = Capacitor.isNativePlatform() ? 60 * 1024 * 1024 : 400 * 1024 * 1024;

interface Meta { url: string; size: number; at: number; type: string }

let dbp: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no idb'));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore(BLOBS);
      r.result.createObjectStore(META, { keyPath: 'url' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  dbp.catch(() => { dbp = null; });
  return dbp;
}

const req = <T,>(q: IDBRequest<T>) => new Promise<T>((res, rej) => { q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
const done = (tx: IDBTransaction) => new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });

/** cache ki key: pixeldrain ke alag alag link ek hi file ban jate hain */
export function cacheKey(url: string): string {
  const u = (url || '').trim();
  const pd = /^https?:\/\/(?:www\.)?pixeldrain\.com\/(?:u|api\/file)\/([\w-]{3,40})/i.exec(u);
  if (pd) return 'pd:' + pd[1];
  return u.split('#')[0];
}

/** is link ki copy device mein hai? (na ho to null) */
export async function getCached(url: string): Promise<Blob | null> {
  const key = cacheKey(url);
  if (!key) return null;
  try {
    const db = await open();
    const tx = db.transaction([BLOBS, META], 'readwrite');
    const blob = await req<Blob | undefined>(tx.objectStore(BLOBS).get(key));
    if (!blob) return null;
    const m = await req<Meta | undefined>(tx.objectStore(META).get(key));
    if (m) tx.objectStore(META).put({ ...m, at: Date.now() });
    return blob;
  } catch {
    return null;
  }
}

export async function hasCached(url: string): Promise<boolean> {
  try {
    const db = await open();
    return !!(await req(db.transaction(META, 'readonly').objectStore(META).getKey(cacheKey(url))));
  } catch {
    return false;
  }
}

/** copy save karo; jagah kam ho to purani hata do. Kamyab hone par true */
export async function putCached(url: string, blob: Blob): Promise<boolean> {
  const key = cacheKey(url);
  if (!key || !blob.size || blob.size > MEDIA_ITEM_MAX) return false;
  try {
    const db = await open();
    await trim(db, blob.size);
    const tx = db.transaction([BLOBS, META], 'readwrite');
    tx.objectStore(BLOBS).put(blob, key);
    tx.objectStore(META).put({ url: key, size: blob.size, at: Date.now(), type: blob.type || '' } satisfies Meta);
    await done(tx);
    notify();
    return true;
  } catch {
    return false; // jagah nahi / storage band — app phir bhi chalti rahe
  }
}

async function allMeta(db: IDBDatabase): Promise<Meta[]> {
  return req<Meta[]>(db.transaction(META, 'readonly').objectStore(META).getAll());
}

/** `need` bytes ki jagah banao */
async function trim(db: IDBDatabase, need: number): Promise<void> {
  const list = await allMeta(db);
  let used = list.reduce((a, m) => a + m.size, 0);
  if (used + need <= MEDIA_CAP) return;
  list.sort((a, b) => a.at - b.at);
  const tx = db.transaction([BLOBS, META], 'readwrite');
  for (const m of list) {
    if (used + need <= MEDIA_CAP) break;
    tx.objectStore(BLOBS).delete(m.url);
    tx.objectStore(META).delete(m.url);
    used -= m.size;
  }
  await done(tx);
}

export async function cacheStats(): Promise<{ count: number; bytes: number; cap: number }> {
  try {
    const list = await allMeta(await open());
    return { count: list.length, bytes: list.reduce((a, m) => a + m.size, 0), cap: MEDIA_CAP };
  } catch {
    return { count: 0, bytes: 0, cap: MEDIA_CAP };
  }
}

export async function clearMediaCache(): Promise<void> {
  try {
    const db = await open();
    const tx = db.transaction([BLOBS, META], 'readwrite');
    tx.objectStore(BLOBS).clear();
    tx.objectStore(META).clear();
    await done(tx);
    notify();
  } catch { /* kuch nahi */ }
}

const listeners = new Set<() => void>();
export const onCacheChange = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
function notify() { listeners.forEach((f) => { try { f(); } catch { /* ignore */ } }); }

/** link ko background mein cache kar do (agar pehle se nahi) — image kholte hi */
const inflight = new Map<string, Promise<void>>();
export function warmCache(url: string, fetcher: (u: string) => Promise<Blob | null>): Promise<void> {
  const key = cacheKey(url);
  const cur = inflight.get(key);
  if (cur) return cur;
  const p = (async () => {
    if (await hasCached(url)) return;
    const b = await fetcher(url);
    if (b) await putCached(url, b);
  })().catch(() => {}).finally(() => { inflight.delete(key); });
  inflight.set(key, p);
  return p;
}

export const fmtBytes = (n: number): string => {
  if (!isFinite(n) || n <= 0) return '0 KB';
  if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 2 : 1) + ' MB';
  return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
};
