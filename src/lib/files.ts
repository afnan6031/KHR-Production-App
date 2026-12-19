/**
 * v20: Unified in-app file & media downloader (Images, Videos, Audio, Documents).
 * - PC / Web: direct download (no external webpage)
 * - Windows Desktop (Electron): Node fetch bridge -> direct save (no CORS issues)
 * - Android App (Capacitor): Documents/KHR folder + share sheet
 */
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { getCached, putCached } from './media';
import { finish, progress, setSaving, startTask } from './downloads';

type DesktopBridge = {
  fetchBytes?: (url: string) => Promise<{ type: string; bytes: Uint8Array }>;
};
const desk = () => (window as unknown as { khrDesktop?: DesktopBridge }).khrDesktop;

function blobToBase64(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(new Error('File parhi nahi ja saki'));
    r.readAsDataURL(b);
  });
}

function base64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Blob([u8], { type });
}

export function isInternalMediaUrl(url: string): boolean {
  return /^https?:\/\/(?:www\.)?(?:pixeldrain\.com\/(?:u|api\/file)\/|i\.ibb\.co\/|ibb\.co\/|files\.catbox\.moe\/)/i.test((url || '').trim());
}

export function normalizeMediaUrl(url: string): string {
  const u = (url || '').trim();
  const pd = /^https?:\/\/(?:www\.)?pixeldrain\.com\/(?:u|api\/file)\/([\w-]{3,40})/i.exec(u);
  if (pd) return 'https://pixeldrain.com/api/file/' + pd[1];
  const gd = /^https?:\/\/drive\.google\.com\/file\/d\/([\w-]+)/i.exec(u);
  if (gd) return 'https://drive.google.com/uc?export=download&id=' + gd[1];
  return u;
}

/** v24: network se blob laana, saath mein (loaded, total) bata'te hue. CORS/format masla ho to null. */
export async function fetchBlobProgress(url: string, onProgress?: (loaded: number, total: number) => void, signal?: AbortSignal): Promise<Blob | null> {
  const r = await fetch(url, { mode: 'cors', signal });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const total = Number(r.headers.get('content-length')) || 0;
  const type = r.headers.get('content-type') || '';
  if (!r.body || !onProgress) {
    const b = await r.blob();
    onProgress?.(b.size, b.size);
    return b.size ? b : null;
  }
  const reader = r.body.getReader();
  const parts: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) { parts.push(value); loaded += value.length; onProgress(loaded, total); }
  }
  return loaded ? new Blob(parts as unknown as BlobPart[], { type }) : null;
}

/** v20/v24: Audio/media bytes ko Blob mein laana — pehle device ki copy, phir internet (aur copy save) */
export async function fetchMediaBlob(rawUrl: string): Promise<Blob | null> {
  const url = normalizeMediaUrl(rawUrl);
  const hit = await getCached(url);
  if (hit) return hit;
  const b = await fetchMediaBlobNet(url);
  if (b) void putCached(url, b);
  return b;
}

async function fetchMediaBlobNet(url: string): Promise<Blob | null> {
  const dk = desk();
  if (dk?.fetchBytes && isInternalMediaUrl(url)) {
    try {
      const r = await dk.fetchBytes(url);
      if (r?.bytes?.length) return new Blob([r.bytes as unknown as BlobPart], { type: r.type || 'audio/mpeg' });
    } catch { /* fallback */ }
  }
  try {
    const r = await fetch(url, { mode: 'cors' });
    if (r.ok) {
      const b = await r.blob();
      if (b.size > 0) return b;
    }
  } catch { /* fallback */ }
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await CapacitorHttp.get({ url, responseType: 'blob', connectTimeout: 25000, readTimeout: 120000 });
      if (res.status >= 200 && res.status < 300 && res.data) {
        const ctKey = Object.keys(res.headers || {}).find((k) => k.toLowerCase() === 'content-type');
        const mime = ctKey ? String(res.headers[ctKey]) : 'audio/mpeg';
        return base64ToBlob(String(res.data), mime);
      }
    } catch { /* ignore */ }
  }
  return null;
}

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/x-matroska': 'mkv',
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
  'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/flac': 'flac',
  'application/pdf': 'pdf', 'text/plain': 'txt', 'application/zip': 'zip'
};

function ensureExt(name: string, mime: string): string {
  const clean = (name || 'file').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'file';
  if (/\.[a-z0-9]{2,6}$/i.test(clean)) return clean;
  const ext = MIME_EXT[(mime || '').split(';')[0].trim().toLowerCase()];
  return ext ? `${clean}.${ext}` : clean;
}

/** wapas: user ko dikhane wala chhota sa message */
export async function saveBlobFile(blob: Blob, name: string): Promise<string> {
  const safe = ensureExt(name, blob.type);
  if (!Capacitor.isNativePlatform()) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safe;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    return 'Download ho gaya: ' + safe;
  }
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
  const data = await blobToBase64(blob);
  let saved = '';
  try {
    await Filesystem.writeFile({ path: 'KHR/' + safe, data, directory: Directory.Documents, recursive: true });
    saved = 'Phone ke Documents/KHR folder mein save: ' + safe;
  } catch {
    /* purane Android par ijazat nahi — share se save karein */
  }
  try {
    const tmp = await Filesystem.writeFile({ path: safe, data, directory: Directory.Cache });
    await Share.share({ title: safe, files: [tmp.uri], dialogTitle: 'File save / share karein' });
  } catch {
    if (!saved) throw new Error('File save nahi hui. Phone mein jagah check karein.');
  }
  return saved || 'Share se save kar lein: ' + safe;
}

/**
 * v20/v24: Koi bhi media URL (image, video, audio, document) seedha app ke andar se download karein
 * — bina kisi external website page khole. Progress (MB, raftar, baqi waqt) DownloadTray mein dikhta hai.
 * Device mein copy ho to internet ke baghair foran save; download hone par copy cache bhi ho jati hai.
 */
export async function downloadMediaUrl(rawUrl: string, name?: string): Promise<string> {
  const url = normalizeMediaUrl(rawUrl);
  const fallbackName = name || url.split('/').pop()?.split('?')[0] || 'khr-file';
  const { task, signal } = startTask(fallbackName);
  const aborted = () => signal.aborted;
  try {
    // 0) device ki copy
    const hit = await getCached(url);
    if (hit) {
      task.fromCache = true;
      progress(task, hit.size, hit.size);
      setSaving(task);
      const msg = await saveBlobFile(hit, ensureExt(fallbackName, hit.type));
      finish(task, 'done', msg);
      return msg;
    }

    let blob: Blob | null = null;

    // 1) seedhi stream (progress ke saath): PC, web, Android WebView
    try {
      blob = await fetchBlobProgress(url, (l, t) => progress(task, l, t), signal);
    } catch (e) {
      if (aborted()) throw new Error('Download cancel ho gaya');
      /* CORS / network — neeche ke tareeqe */
    }

    // 2) Windows Electron: Node bridge (CORS ke baghair; progress nahi)
    const dk = desk();
    if (!blob && dk?.fetchBytes && isInternalMediaUrl(url)) {
      const r = await dk.fetchBytes(url);
      blob = new Blob([r.bytes as unknown as BlobPart], { type: r.type || 'application/octet-stream' });
      progress(task, blob.size, blob.size);
    }

    // 3) Android native HTTP
    if (!blob && Capacitor.isNativePlatform()) {
      const res = await CapacitorHttp.get({ url, responseType: 'blob', connectTimeout: 25000, readTimeout: 180000 });
      if (res.status >= 200 && res.status < 300 && res.data) {
        const ctKey = Object.keys(res.headers || {}).find((k) => k.toLowerCase() === 'content-type');
        const mime = ctKey ? String(res.headers[ctKey]) : 'application/octet-stream';
        blob = base64ToBlob(String(res.data), mime);
        progress(task, blob.size, blob.size);
      }
    }

    if (blob) {
      void putCached(url, blob);
      setSaving(task);
      const msg = await saveBlobFile(blob, ensureExt(fallbackName, blob.type));
      finish(task, 'done', msg);
      return msg;
    }

    // 4) Aakhri raasta: browser ka direct download (progress browser khud dikhata hai)
    const dlUrl = /^https:\/\/pixeldrain\.com\/api\/file\//i.test(url) ? url + '?download' : url;
    const a = document.createElement('a');
    a.href = dlUrl;
    a.download = fallbackName;
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
    const msg = 'Download shuru ho gaya: ' + fallbackName;
    finish(task, 'done', msg);
    return msg;
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Download nahi hua';
    finish(task, signal.aborted ? 'cancel' : 'err', msg);
    throw e;
  }
}
