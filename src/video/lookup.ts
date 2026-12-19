/**
 * v24: Tasveer dhoondna (Wikipedia / Wikimedia Commons) — sirf wahi jin ka license maloom ho (CC0, public domain, CC BY, CC BY-SA).
 * - Search se mili tasveer ko "sahi shakhs" tabhi maana jata hai jab Wikipedia ka page naam se barabar ho aur disambiguation na ho.
 * - Mashkook ho to kuch nahi lagta (nameplate / initials). Galat shakhs ki tasveer lagana se behtar hai khali chhorna.
 * - Credit har tasveer ke saath save hota hai (video ke description mein dena aap ki zimmedari hai).
 * Internet chahiye; offline ho to khud chhor deta hai. Aap apni tasveer upload bhi kar sakte hain (wo hamesha is se behtar hai).
 */
export interface Found { blob: Blob; credit: string; source: string; title: string; license: string }

const OK_LIC = /^(?:cc0|cc[- ]by(?:[- ]sa)?(?:[- ]\d(?:\.\d)?)?|public domain|pd[- ]|attribution|gfdl|copyrighted free use)/i;
const strip = (h: string) => h.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/\s+/g, ' ').trim();

const LANDMARK_TITLES: Record<string, string> = {
  'white house': 'White House', 'us capitol': 'United States Capitol', pentagon: 'The Pentagon', 'statue of liberty': 'Statue of Liberty', 'eiffel tower': 'Eiffel Tower', 'big ben': 'Big Ben', 'taj mahal': 'Taj Mahal',
  'badshahi mosque': 'Badshahi Mosque', 'faisal mosque': 'Faisal Mosque', 'minar-e-pakistan': 'Minar-e-Pakistan', 'burj khalifa': 'Burj Khalifa', 'golden gate bridge': 'Golden Gate Bridge', 'empire state building': 'Empire State Building', 'lahore fort': 'Lahore Fort', kaaba: 'Kaaba', colosseum: 'Colosseum', kremlin: 'Moscow Kremlin', 'great wall of china': 'Great Wall of China', 'wall street': 'Wall Street', 'times square': 'Times Square', 'hollywood sign': 'Hollywood Sign', 'lincoln memorial': 'Lincoln Memorial', 'supreme court': 'Supreme Court of the United States', k2: 'K2'
};

async function jget<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return (await r.json()) as T;
}

/** naam (shakhs) ya landmark ki tasveer */
export async function findImage(name: string, kind: 'person' | 'landmark', signal?: AbortSignal): Promise<Found | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const title = kind === 'landmark' ? LANDMARK_TITLES[name.toLowerCase()] || name : name;
  type Sum = { type?: string; title?: string; description?: string; extract?: string; thumbnail?: { source: string }; originalimage?: { source: string } };
  const sum = await jget<Sum>('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title.replace(/ /g, '_')) + '?redirect=true', signal);
  if (!sum || sum.type !== 'standard' || !sum.title) return null;
  if (kind === 'person') {
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, '').trim();
    const want = norm(name).split(' ');
    const got = norm(sum.title);
    if (!want.every((w) => got.includes(w))) return null; // naam barabar nahi
    if (!/\b(?:born|is an?|was an?)\b/i.test(sum.extract || '') && !sum.description) return null;
    if (/\b(?:may refer to|disambiguation)\b/i.test(sum.extract || '')) return null;
  }
  const src = sum.originalimage?.source || sum.thumbnail?.source;
  if (!src) return null;
  const m = /\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/]+)/i.exec(src);
  if (!m) return null; // Commons par nahi (non-free / fair-use ho sakti hai)
  const file = decodeURIComponent(m[1]);
  type Info = { query?: { pages?: Record<string, { imageinfo?: { thumburl?: string; url?: string; extmetadata?: Record<string, { value?: string }> }[] }> } };
  const info = await jget<Info>('https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=900&titles=' + encodeURIComponent('File:' + file), signal);
  const page = Object.values(info.query?.pages || {})[0];
  const ii = page?.imageinfo?.[0];
  if (!ii) return null;
  const md = ii.extmetadata || {};
  const lic = strip(md.LicenseShortName?.value || '');
  if (!lic || !OK_LIC.test(lic)) return null;
  if ((md.NonFree?.value || '').toLowerCase() === 'true') return null;
  const artist = strip(md.Artist?.value || '') || 'Unknown author';
  const url = ii.thumburl || ii.url;
  if (!url) return null;
  const r = await fetch(url, { signal });
  if (!r.ok) return null;
  const blob = await r.blob();
  return { blob, credit: `${artist} / Wikimedia Commons / ${lic}`, source: 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(file), title: sum.title, license: lic };
}
