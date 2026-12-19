/** v24: Browser mein assets load karna — relief map, fonts, grain, user ki tasveerein */
import oswald400 from '@fontsource/oswald/files/oswald-latin-400-normal.woff2?url';
import oswald700 from '@fontsource/oswald/files/oswald-latin-700-normal.woff2?url';
import pf500 from '@fontsource/playfair-display/files/playfair-display-latin-500-normal.woff2?url';
import pf700 from '@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff2?url';
import { loadGeo } from './geo';
import { makeGrain, type Assets } from './render';
import { reliefFromRGBA } from './terrain';

let fontsP: Promise<void> | null = null;
export function loadFonts(): Promise<void> {
  if (fontsP) return fontsP;
  fontsP = (async () => {
    const faces: [string, string, string][] = [['Oswald', oswald400, '400'], ['Oswald', oswald700, '700'], ['Playfair Display', pf500, '500'], ['Playfair Display', pf700, '700']];
    await Promise.all(faces.map(async ([fam, url, w]) => {
      try { const f = new FontFace(fam, `url(${url})`, { weight: w }); await f.load(); document.fonts.add(f); } catch { /* system font chal jayega */ }
    }));
  })();
  return fontsP;
}

let terrainP: Promise<HTMLCanvasElement> | null = null;
function loadTerrain(): Promise<HTMLCanvasElement> {
  if (terrainP) return terrainP;
  terrainP = new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
      const x = c.getContext('2d', { willReadFrequently: true })!;
      x.drawImage(im, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height);
      x.putImageData(new ImageData(reliefFromRGBA(d.data, c.width, c.height) as unknown as Uint8ClampedArray<ArrayBuffer>, c.width, c.height), 0, 0);
      resolve(c);
    };
    im.onerror = () => reject(new Error('Map ki tasveer load nahi hui'));
    im.src = import.meta.env.BASE_URL + 'video/terrain.jpg';
  });
  terrainP.catch(() => { terrainP = null; });
  return terrainP;
}

export interface Store extends Assets {
  /** user ki tasveer: id → bitmap */
  put(id: string, src: Blob): Promise<void>;
  has(id: string): boolean;
  clips: Map<string, HTMLVideoElement>;
}

export async function loadAssets(): Promise<Store> {
  const [terrain, geo] = await Promise.all([loadTerrain(), loadGeo(), loadFonts()]);
  const imgs = new Map<string, ImageBitmap>();
  const clips = new Map<string, HTMLVideoElement>();
  return {
    terrain, geo, clips,
    makeCanvas: (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; },
    grain: makeGrain((w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }),
    img: (id) => imgs.get(id) || null,
    has: (id) => imgs.has(id),
    async put(id, blob) { imgs.get(id)?.close?.(); imgs.set(id, await createImageBitmap(blob)); },
    videoFrame: (id) => { const v = clips.get(id); return v && v.readyState >= 2 ? v : null; }
  };
}
