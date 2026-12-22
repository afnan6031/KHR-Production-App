/**
 * v24: Media offline cache.
 * Jo image / video / audio / file ek dafa dekh li ya download kar li, wo app ki apni storage (IndexedDB) mein
 * save ho jati hai — agli dafa internet ke baghair bhi wahi dikhti hai, aur live internet par nirbhar nahi.
 * Storage bhar jaye to sab se purani (kam istemal wali) khud hat jati hain.
 */
import { normalizeMediaUrl } from './files';

const DB = 'khr-media';
const STORE = 'blobs';
export const CACHE_MAX_BYTES = 800 * 1024 * 1024; // kul
export const CACHE_MAX_ITEM = 400 * 1024 * 1024; // ek file

interface Rec { url: string; blob: Blob; size: number; at: number }

let dbp: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no idb'));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      const s = r.result.createObjectStore(STORE, { keyPath: 'url' });
      s.createIndex('at', 'at');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { dbp = null; reject(r.error); };
  });
  return dbp;
}

export const cacheKey = (url: string) => normalizeMediaUrl(url).replace(/#.*$/, '');
const cacheable = (url: string) => /^https?:\/\//i.test(url);

/** Windows app: asli disk cache (app ka folder) — restart ke baad bhi bacha rehta hai */
interface DiskBridge {
  cacheGet?: (url: string) => Promise<{ type: string; bytes: Uint8Array } | null>;
  cachePut?: (url: string, bytes: Uint8Array, type: string) => Promise<boolean>;
  cacheFetch?: (url: string) => Promise<boolean>;
  cacheInfo?: () => Promise<{ dir: string; bytes: number; count: number }>;
  cacheClear?: () => Promise<boolean>;
}
const disk = (): DiskBridge | undefined => (window as unknown as { khrDesktop?: DiskBridge }).khrDesktop;

// storage ko "persistent" maango taake browser / WebView bhari hone par khud na mitaye
let askedPersist = false;
function askPersist() {
  if (askedPersist) return;
  askedPersist = true;
  try { void navigator.storage?.persist?.(); } catch { /* koi baat nahi */ }
}

export async function cacheGet(url: string): Promise<Blob | null> {
  if (!cacheable(url)) return null;
  const b = await cacheGetIdb(url);
  if (b) return b;
  const dk = disk();
  if (dk?.cacheGet) {
    try {
      const r = await dk.cacheGet(cacheKey(url));
      if (r?.bytes?.length) return new Blob([r.bytes as unknown as BlobPart], { type: r.type || 'application/octet-stream' });
    } catch { /* agla */ }
  }
  return null;
}

async function cacheGetIdb(url: string): Promise<Blob | null> {
  try {
    askPersist();
    const db = await open();
    const key = cacheKey(url);
    return await new Promise<Blob | null>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      const st = tx.objectStore(STORE);
      const q = st.get(key);
      q.onsuccess = () => {
        const rec = q.result as Rec | undefined;
        if (rec?.blob) {
          st.put({ ...rec, at: Date.now() }); // istemal hua: eviction mein peechhe
          resolve(rec.blob);
        } else resolve(null);
      };
      q.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function cacheHas(url: string): Promise<boolean> {
  if (!cacheable(url)) return false;
  if (disk()?.cacheGet) return !!(await cacheGet(url));
  try {
    const db = await open();
    return await new Promise<boolean>((resolve) => {
      const q = db.transaction(STORE, 'readonly').objectStore(STORE).count(cacheKey(url));
      q.onsuccess = () => resolve(q.result > 0);
      q.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

let putsSinceCheck = 0;
export async function cachePut(url: string, blob: Blob): Promise<void> {
  if (!cacheable(url) || !blob.size || blob.size > CACHE_MAX_ITEM) return;
  const dk = disk();
  if (dk?.cachePut) {
    try { void dk.cachePut(cacheKey(url), new Uint8Array(await blob.arrayBuffer()), blob.type); } catch { /* agla */ }
  }
  try {
    const db = await open();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ url: cacheKey(url), blob, size: blob.size, at: Date.now() } as Rec);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve(); // jagah nahi: chup chap chhor do
    });
    putsSinceCheck += blob.size > 2 * 1024 * 1024 ? 10 : 1;
    if (putsSinceCheck >= 10) { putsSinceCheck = 0; void evict(); }
  } catch {
    /* storage band / bhari ho to koi baat nahi */
  }
}

async function evict(): Promise<void> {
  try {
    const db = await open();
    const items: { url: string; size: number; at: number }[] = [];
    await new Promise<void>((resolve) => {
      const q = db.transaction(STORE, 'readonly').objectStore(STORE).openCursor();
      q.onsuccess = () => {
        const c = q.result;
        if (!c) return resolve();
        const r = c.value as Rec;
        items.push({ url: r.url, size: r.size, at: r.at });
        c.continue();
      };
      q.onerror = () => resolve();
    });
    let total = items.reduce((a, b) => a + b.size, 0);
    if (total <= CACHE_MAX_BYTES) return;
    items.sort((a, b) => a.at - b.at);
    const tx = db.transaction(STORE, 'readwrite');
    const st = tx.objectStore(STORE);
    for (const it of items) {
      if (total <= CACHE_MAX_BYTES * 0.85) break;
      st.delete(it.url);
      total -= it.size;
    }
  } catch {
    /* koi baat nahi */
  }
}

export async function cacheSize(): Promise<{ bytes: number; count: number; dir?: string }> {
  const dk = disk();
  if (dk?.cacheInfo) {
    try { return await dk.cacheInfo(); } catch { /* neeche */ }
  }
  try {
    const db = await open();
    return await new Promise((resolve) => {
      let bytes = 0, count = 0;
      const q = db.transaction(STORE, 'readonly').objectStore(STORE).openCursor();
      q.onsuccess = () => {
        const c = q.result;
        if (!c) return resolve({ bytes, count });
        bytes += (c.value as Rec).size; count++;
        c.continue();
      };
      q.onerror = () => resolve({ bytes, count });
    });
  } catch {
    return { bytes: 0, count: 0 };
  }
}

export async function cacheClear(): Promise<void> {
  try { await disk()?.cacheClear?.(); } catch { /* koi baat nahi */ }
  try {
    const db = await open();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    /* koi baat nahi */
  }
}

/* ---------- blob URL (ek hi file baar baar na banani pade) ---------- */
const mem = new Map<string, string>();
export const memUrl = (url: string) => mem.get(cacheKey(url));
export function blobUrlFor(url: string, blob: Blob): string {
  const k = cacheKey(url);
  const have = mem.get(k);
  if (have) return have;
  const o = URL.createObjectURL(blob);
  mem.set(k, o);
  if (mem.size > 300) {
    const first = mem.keys().next().value as string | undefined;
    if (first) { URL.revokeObjectURL(mem.get(first)!); mem.delete(first); }
  }
  return o;
}

/** Cache mein na ho to network se image la kar save kar do (page par dikh chuki image ke liye, browser ki apni cache se foran) */
const inflight = new Set<string>();
export async function warmImage(url: string): Promise<void> {
  const k = cacheKey(url);
  if (!cacheable(k) || inflight.has(k) || mem.has(k)) return;
  inflight.add(k);
  try {
    const dk = disk();
    if (dk?.cacheFetch) { await dk.cacheFetch(k); return; } // main process: CORS ke baghair, disk par
    if (await cacheHas(k)) return;
    const r = await fetch(k, { mode: 'cors' });
    if (!r.ok) return;
    const b = await r.blob();
    if (b.type.startsWith('image/') || b.size) await cachePut(k, b);
  } catch {
    /* CORS / internet — koi baat nahi, agli dafa */
  } finally {
    inflight.delete(k);
  }
}

/** Profile photos, banners, thumbnails waghera pehle se save kar lo taake offline bhi sab dikhe (3 ek saath, halka) */
const warmQueue: string[] = [];
let warmRunning = 0;
export function prewarmImages(urls: (string | null | undefined)[]) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  for (const u of urls) if (u && cacheable(u) && !warmQueue.includes(u)) warmQueue.push(u);
  const pump = () => {
    while (warmRunning < 3 && warmQueue.length) {
      const u = warmQueue.shift()!;
      warmRunning++;
      warmImage(u).finally(() => { warmRunning--; window.setTimeout(pump, 150); });
    }
  };
  window.setTimeout(pump, 2500); // app khulte hi load na dalo
}
