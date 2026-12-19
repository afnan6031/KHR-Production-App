/**
 * v24: Geography — mulk, US states (Natural Earth, public domain), shehar, landmarks, companies ke HQ.
 * Sab kuch offline; internet ki zaroorat nahi.
 */
import { feature } from 'topojson-client';
import type { Place } from './types';

export interface GeoFeat {
  name: string;
  type: 'country' | 'state';
  /** har polygon: [outer ring, ...holes], har ring [lon,lat,lon,lat…] */
  polys: Float32Array[][];
  bbox: [number, number, number, number]; // minLon, minLat, maxLon, maxLat (poori shakal)
  main: [number, number, number, number]; // sab se bare hisse (mainland) ka bbox
}
export interface GeoData { countries: GeoFeat[]; states: GeoFeat[]; byKey: Map<string, GeoFeat> }

const k = (type: string, name: string) => type + ':' + name.toLowerCase();

function ringsOf(geom: { type: string; coordinates: unknown }): number[][][][] {
  if (geom.type === 'Polygon') return [geom.coordinates as number[][][]];
  if (geom.type === 'MultiPolygon') return geom.coordinates as number[][][][];
  return [];
}
const area = (r: number[][]) => {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
  return Math.abs(a / 2);
};
function build(type: 'country' | 'state', fc: { features: { properties: { name: string }; geometry: { type: string; coordinates: unknown } }[] }): GeoFeat[] {
  return fc.features.map((f) => {
    const polys = ringsOf(f.geometry);
    let bb: GeoFeat['bbox'] = [180, 90, -180, -90];
    let best = -1;
    let main: GeoFeat['main'] = [180, 90, -180, -90];
    for (const p of polys) {
      const o = p[0];
      let b: GeoFeat['bbox'] = [180, 90, -180, -90];
      for (const [x, y] of o) { b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; }
      bb = [Math.min(bb[0], b[0]), Math.min(bb[1], b[1]), Math.max(bb[2], b[2]), Math.max(bb[3], b[3])];
      const a = area(o);
      if (a > best) { best = a; main = b; }
    }
    return {
      name: f.properties.name,
      type,
      polys: polys.map((p) => p.map((ring) => { const a = new Float32Array(ring.length * 2); ring.forEach((c, i) => { a[i * 2] = c[0]; a[i * 2 + 1] = c[1]; }); return a; })),
      bbox: bb,
      main
    };
  });
}

let cache: Promise<GeoData> | null = null;
export function loadGeo(): Promise<GeoData> {
  if (cache) return cache;
  cache = (async () => {
    const [w, u] = await Promise.all([
      import('world-atlas/countries-50m.json').then((m) => (m as { default: unknown }).default),
      import('us-atlas/states-10m.json').then((m) => (m as { default: unknown }).default)
    ]);
    const wt = w as { objects: { countries: unknown } };
    const ut = u as { objects: { states: unknown } };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cf = feature(wt as any, wt.objects.countries as any) as any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sf = feature(ut as any, ut.objects.states as any) as any;
    const countries = build('country', cf);
    const states = build('state', sf);
    const byKey = new Map<string, GeoFeat>();
    for (const c of countries) byKey.set(k('country', c.name), c);
    for (const s of states) byKey.set(k('state', s.name), s);
    return { countries, states, byKey };
  })();
  return cache;
}

export const featOf = (g: GeoData, type: 'country' | 'state', name: string) => g.byKey.get(k(type, name));

/* ---------------- naam → mulk (aliases) ---------------- */
/** key: chhota (lowercase) naam jo script mein aa sakta hai → atlas ka naam */
export const COUNTRY_ALIASES: Record<string, string> = {
  'united states': 'United States of America', 'united states of america': 'United States of America', usa: 'United States of America', 'u.s.': 'United States of America', 'u.s.a.': 'United States of America', america: 'United States of America', 'the states': 'United States of America',
  'united kingdom': 'United Kingdom', uk: 'United Kingdom', 'u.k.': 'United Kingdom', britain: 'United Kingdom', 'great britain': 'United Kingdom', england: 'United Kingdom', scotland: 'United Kingdom', wales: 'United Kingdom',
  uae: 'United Arab Emirates', emirates: 'United Arab Emirates', 'united arab emirates': 'United Arab Emirates',
  'south korea': 'South Korea', 'north korea': 'North Korea', korea: 'South Korea', 'south africa': 'South Africa',
  'saudi arabia': 'Saudi Arabia', saudi: 'Saudi Arabia', 'new zealand': 'New Zealand', 'sri lanka': 'Sri Lanka', 'czech republic': 'Czechia', 'ivory coast': "Côte d'Ivoire",
  'dr congo': 'Dem. Rep. Congo', 'democratic republic of the congo': 'Dem. Rep. Congo', burma: 'Myanmar', holland: 'Netherlands', 'the netherlands': 'Netherlands', turkiye: 'Turkey', 'türkiye': 'Turkey',
  'east timor': 'Timor-Leste', swaziland: 'eSwatini', 'north macedonia': 'Macedonia', 'bosnia and herzegovina': 'Bosnia and Herz.', 'dominican republic': 'Dominican Rep.', 'central african republic': 'Central African Rep.', 'equatorial guinea': 'Eq. Guinea'
};
const PLAIN_COUNTRIES = ['Afghanistan', 'Albania', 'Algeria', 'Angola', 'Argentina', 'Armenia', 'Australia', 'Austria', 'Azerbaijan', 'Bahrain', 'Bangladesh', 'Belarus', 'Belgium', 'Bolivia', 'Brazil', 'Bulgaria', 'Cambodia', 'Cameroon', 'Canada', 'Chad', 'Chile', 'China', 'Colombia', 'Cuba', 'Cyprus', 'Denmark', 'Ecuador', 'Egypt', 'Eritrea', 'Estonia', 'Ethiopia', 'Finland', 'France', 'Germany', 'Ghana', 'Greece', 'Greenland', 'Guatemala', 'Haiti', 'Hungary', 'Iceland', 'India', 'Indonesia', 'Iran', 'Iraq', 'Ireland', 'Israel', 'Italy', 'Jamaica', 'Japan', 'Jordan', 'Kazakhstan', 'Kenya', 'Kuwait', 'Kyrgyzstan', 'Laos', 'Latvia', 'Lebanon', 'Libya', 'Lithuania', 'Madagascar', 'Malaysia', 'Mali', 'Mexico', 'Moldova', 'Mongolia', 'Morocco', 'Mozambique', 'Myanmar', 'Nepal', 'Netherlands', 'Nicaragua', 'Niger', 'Nigeria', 'Norway', 'Oman', 'Pakistan', 'Palestine', 'Panama', 'Paraguay', 'Peru', 'Philippines', 'Poland', 'Portugal', 'Qatar', 'Romania', 'Russia', 'Rwanda', 'Senegal', 'Serbia', 'Singapore', 'Slovakia', 'Slovenia', 'Somalia', 'Spain', 'Sudan', 'Sweden', 'Switzerland', 'Syria', 'Taiwan', 'Tajikistan', 'Tanzania', 'Thailand', 'Tunisia', 'Turkey', 'Turkmenistan', 'Uganda', 'Ukraine', 'Uruguay', 'Uzbekistan', 'Venezuela', 'Vietnam', 'Yemen', 'Zambia', 'Zimbabwe', 'Bhutan', 'Brunei', 'Maldives', 'Georgia'];
for (const c of PLAIN_COUNTRIES) COUNTRY_ALIASES[c.toLowerCase()] = c;
COUNTRY_ALIASES['georgia'] = 'Georgia'; // country; state se farq context se hota hai (resolve mein)

const STATE_NAMES = ['Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware', 'Florida', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine', 'Maryland', 'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada', 'New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma', 'Oregon', 'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah', 'Vermont', 'Virginia', 'Washington', 'West Virginia', 'Wisconsin', 'Wyoming'];
export const STATE_SET = new Set(STATE_NAMES.map((s) => s.toLowerCase()));

/* ---------------- shehar / landmarks / companies ---------------- */
type G = [string, number, number, ('city' | 'landmark' | 'org' | 'region')?, string[]?];
const CITIES: G[] = [
  ['Washington, D.C.', 38.9072, -77.0369, 'city', ['washington dc', 'washington d.c.', 'washington, dc', 'washington, d.c.', 'dc', 'the capital']],
  ['New York', 40.7128, -74.006, 'city', ['new york city', 'nyc', 'manhattan']], ['Los Angeles', 34.0522, -118.2437, 'city', ['la', 'l.a.', 'hollywood']], ['San Francisco', 37.7749, -122.4194, 'city', ['sf']],
  ['San Jose', 37.3382, -121.8863, 'city'], ['Santa Clara', 37.3541, -121.9552, 'city'], ['Silicon Valley', 37.39, -122.08, 'region'], ['Cupertino', 37.323, -122.0322, 'city'], ['Mountain View', 37.3861, -122.0839, 'city'], ['Palo Alto', 37.4419, -122.143, 'city'], ['Menlo Park', 37.4530, -122.1817, 'city'],
  ['Seattle', 47.6062, -122.3321, 'city'], ['Redmond', 47.674, -122.1215, 'city'], ['Chicago', 41.8781, -87.6298, 'city'], ['Houston', 29.7604, -95.3698, 'city'], ['Dallas', 32.7767, -96.797, 'city'], ['Austin', 30.2672, -97.7431, 'city'], ['Miami', 25.7617, -80.1918, 'city'],
  ['Boston', 42.3601, -71.0589, 'city'], ['Las Vegas', 36.1699, -115.1398, 'city'], ['Denver', 39.7392, -104.9903, 'city'], ['Atlanta', 33.749, -84.388, 'city'], ['Detroit', 42.3314, -83.0458, 'city'], ['Philadelphia', 39.9526, -75.1652, 'city'], ['Phoenix', 33.4484, -112.074, 'city'], ['Louisville', 38.2527, -85.7585, 'city'], ['Hawthorne', 33.9164, -118.3526, 'city'], ['Starbase', 25.9973, -97.1561, 'city', ['boca chica']],
  ['Toronto', 43.6532, -79.3832, 'city'], ['Vancouver', 49.2827, -123.1207, 'city'], ['Montreal', 45.5019, -73.5674, 'city'], ['Ottawa', 45.4215, -75.6972, 'city'], ['Mexico City', 19.4326, -99.1332, 'city'],
  ['London', 51.5074, -0.1278, 'city'], ['Paris', 48.8566, 2.3522, 'city'], ['Berlin', 52.52, 13.405, 'city'], ['Rome', 41.9028, 12.4964, 'city'], ['Madrid', 40.4168, -3.7038, 'city'], ['Amsterdam', 52.3676, 4.9041, 'city'], ['Brussels', 50.8503, 4.3517, 'city'], ['Zurich', 47.3769, 8.5417, 'city'], ['Vienna', 48.2082, 16.3738, 'city'], ['Stockholm', 59.3293, 18.0686, 'city'], ['Oslo', 59.9139, 10.7522, 'city'], ['Dublin', 53.3498, -6.2603, 'city'], ['Lisbon', 38.7223, -9.1393, 'city'], ['Athens', 37.9838, 23.7275, 'city'], ['Moscow', 55.7558, 37.6173, 'city'], ['Kyiv', 50.4501, 30.5234, 'city', ['kiev']], ['Warsaw', 52.2297, 21.0122, 'city'], ['Istanbul', 41.0082, 28.9784, 'city'], ['Ankara', 39.9334, 32.8597, 'city'],
  ['Dubai', 25.2048, 55.2708, 'city'], ['Abu Dhabi', 24.4539, 54.3773, 'city'], ['Riyadh', 24.7136, 46.6753, 'city'], ['Jeddah', 21.4858, 39.1925, 'city'], ['Mecca', 21.3891, 39.8579, 'city', ['makkah']], ['Medina', 24.5247, 39.5692, 'city', ['madinah']], ['Doha', 25.2854, 51.531, 'city'], ['Kuwait City', 29.3759, 47.9774, 'city'], ['Tehran', 35.6892, 51.389, 'city'], ['Baghdad', 33.3152, 44.3661, 'city'], ['Jerusalem', 31.7683, 35.2137, 'city'], ['Tel Aviv', 32.0853, 34.7818, 'city'], ['Gaza', 31.5, 34.4667, 'city'], ['Damascus', 33.5138, 36.2765, 'city'], ['Beirut', 33.8938, 35.5018, 'city'], ['Amman', 31.9454, 35.9284, 'city'],
  ['Cairo', 30.0444, 31.2357, 'city'], ['Lagos', 6.5244, 3.3792, 'city'], ['Nairobi', -1.2921, 36.8219, 'city'], ['Johannesburg', -26.2041, 28.0473, 'city'], ['Cape Town', -33.9249, 18.4241, 'city'], ['Addis Ababa', 9.03, 38.74, 'city'], ['Casablanca', 33.5731, -7.5898, 'city'],
  ['Karachi', 24.8607, 67.0011, 'city'], ['Lahore', 31.5204, 74.3587, 'city'], ['Islamabad', 33.6844, 73.0479, 'city'], ['Rawalpindi', 33.5651, 73.0169, 'city'], ['Peshawar', 34.0151, 71.5249, 'city'], ['Quetta', 30.1798, 66.975, 'city'], ['Multan', 30.1575, 71.5249, 'city'], ['Faisalabad', 31.418, 73.079, 'city'], ['Rahim Yar Khan', 28.4202, 70.2952, 'city'], ['Gwadar', 25.1216, 62.3254, 'city'], ['Hyderabad', 25.396, 68.3578, 'city'], ['Sialkot', 32.4945, 74.5229, 'city'], ['Gujranwala', 32.1877, 74.1945, 'city'], ['Bahawalpur', 29.3956, 71.6836, 'city'], ['Sukkur', 27.7052, 68.8574, 'city'], ['Gilgit', 35.9208, 74.3144, 'city'],
  ['New Delhi', 28.6139, 77.209, 'city', ['delhi']], ['Mumbai', 19.076, 72.8777, 'city', ['bombay']], ['Bangalore', 12.9716, 77.5946, 'city', ['bengaluru']], ['Kolkata', 22.5726, 88.3639, 'city'], ['Chennai', 13.0827, 80.2707, 'city'], ['Dhaka', 23.8103, 90.4125, 'city'], ['Kabul', 34.5553, 69.2075, 'city'], ['Colombo', 6.9271, 79.8612, 'city'], ['Kathmandu', 27.7172, 85.324, 'city'],
  ['Beijing', 39.9042, 116.4074, 'city'], ['Shanghai', 31.2304, 121.4737, 'city'], ['Shenzhen', 22.5431, 114.0579, 'city'], ['Hong Kong', 22.3193, 114.1694, 'city'], ['Taipei', 25.033, 121.5654, 'city'], ['Tainan', 22.9999, 120.227, 'city'], ['Hsinchu', 24.8138, 120.9675, 'city'], ['Tokyo', 35.6762, 139.6503, 'city'], ['Osaka', 34.6937, 135.5023, 'city'], ['Seoul', 37.5665, 126.978, 'city'], ['Singapore', 1.3521, 103.8198, 'city'], ['Bangkok', 13.7563, 100.5018, 'city'], ['Jakarta', -6.2088, 106.8456, 'city'], ['Kuala Lumpur', 3.139, 101.6869, 'city'], ['Manila', 14.5995, 120.9842, 'city'], ['Hanoi', 21.0278, 105.8342, 'city'],
  ['Sydney', -33.8688, 151.2093, 'city'], ['Melbourne', -37.8136, 144.9631, 'city'], ['Auckland', -36.8485, 174.7633, 'city'],
  ['São Paulo', -23.5505, -46.6333, 'city', ['sao paulo']], ['Rio de Janeiro', -22.9068, -43.1729, 'city'], ['Buenos Aires', -34.6037, -58.3816, 'city'], ['Lima', -12.0464, -77.0428, 'city'], ['Bogotá', 4.711, -74.0721, 'city', ['bogota']], ['Santiago', -33.4489, -70.6693, 'city'], ['Havana', 23.1136, -82.3666, 'city']
];
const LANDMARKS: G[] = [
  ['White House', 38.8977, -77.0365, 'landmark'], ['US Capitol', 38.8899, -77.0091, 'landmark', ['u.s. capitol', 'the capitol', 'capitol building', 'capitol hill', 'united states capitol']], ['Pentagon', 38.8719, -77.0563, 'landmark'], ['Supreme Court', 38.8906, -77.0044, 'landmark'], ['Lincoln Memorial', 38.8893, -77.0502, 'landmark'],
  ['Statue of Liberty', 40.6892, -74.0445, 'landmark'], ['Empire State Building', 40.7484, -73.9857, 'landmark'], ['Wall Street', 40.7069, -74.0113, 'landmark'], ['Times Square', 40.758, -73.9855, 'landmark'], ['Golden Gate Bridge', 37.8199, -122.4783, 'landmark'], ['Hollywood Sign', 34.1341, -118.3215, 'landmark'],
  ['Eiffel Tower', 48.8584, 2.2945, 'landmark'], ['Big Ben', 51.5007, -0.1246, 'landmark'], ['Buckingham Palace', 51.5014, -0.1419, 'landmark'], ['Colosseum', 41.8902, 12.4922, 'landmark'], ['Kremlin', 55.752, 37.6175, 'landmark'], ['Taj Mahal', 27.1751, 78.0421, 'landmark'], ['Kaaba', 21.4225, 39.8262, 'landmark'], ['Masjid al-Haram', 21.4225, 39.8262, 'landmark'], ['Burj Khalifa', 25.1972, 55.2744, 'landmark'], ['Great Wall of China', 40.4319, 116.5704, 'landmark', ['great wall']],
  ['Badshahi Mosque', 31.5883, 74.3109, 'landmark'], ['Faisal Mosque', 33.7295, 73.0372, 'landmark'], ['Minar-e-Pakistan', 31.5925, 74.3095, 'landmark'], ['Mazar-e-Quaid', 24.8754, 67.0388, 'landmark'], ['Lahore Fort', 31.5889, 74.3153, 'landmark'], ['K2', 35.8825, 76.5133, 'landmark']
];
const ORGS: G[] = [
  ['NVIDIA', 37.3707, -121.9672, 'org', ['nvidia hq', 'nvidia headquarters']], ['Apple', 37.3349, -122.009, 'org', ['apple park']], ['Google', 37.422, -122.0841, 'org', ['googleplex', 'alphabet']], ['Microsoft', 47.6396, -122.1283, 'org'], ['Meta', 37.4848, -122.1484, 'org', ['facebook']], ['Amazon', 47.6154, -122.3376, 'org'],
  ['Tesla', 30.2222, -97.6171, 'org'], ['SpaceX', 25.9973, -97.1561, 'org'], ['OpenAI', 37.7625, -122.4155, 'org'], ['Anthropic', 37.7909, -122.401, 'org'], ['Intel', 37.3875, -121.9636, 'org'], ['AMD', 37.3858, -121.9686, 'org'], ['TSMC', 24.7736, 121.0066, 'org'], ['Samsung', 37.2576, 127.0595, 'org'], ['Huawei', 22.6588, 114.0594, 'org'], ['Alibaba', 30.2741, 120.0201, 'org'], ['Netflix', 37.2579, -121.9626, 'org']
];
/** description wali list se "Place" banao */
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const GAZ = new Map<string, Place>();
for (const [list, kind] of [[CITIES, 'city'], [LANDMARKS, 'landmark'], [ORGS, 'org']] as const) {
  for (const [name, lat, lon, kk, aliases] of list) {
    const p: Place = { name, lon, lat, kind: (kk as Place['kind']) || kind };
    GAZ.set(norm(name), p);
    for (const a of aliases || []) GAZ.set(norm(a), p);
  }
}
export const ORG_NAMES = new Set(ORGS.map((o) => o[0].toLowerCase()));
export const LANDMARK_NAMES = new Set(LANDMARKS.map((o) => o[0].toLowerCase()));
/** sab naam jo dhoondne hain, lambe pehle (taake "New York" "York" se pehle mile) */
export const ALL_KEYS: string[] = [...new Set([...GAZ.keys(), ...Object.keys(COUNTRY_ALIASES), ...STATE_SET])].sort((a, b) => b.length - a.length);

export interface Resolved { kind: 'country' | 'state' | 'place'; name: string; place: Place; ambiguous?: string }

/** geo ke bbox se Place (markaz) */
export function placeOfFeat(f: GeoFeat): Place {
  const b = f.main;
  return { name: f.name === 'United States of America' ? 'United States' : f.name, geoName: f.name, lon: (b[0] + b[2]) / 2, lat: (b[1] + b[3]) / 2, kind: f.type === 'state' ? 'state' : 'country' };
}

/** matn ka ek lafz / jumla → jagah (ya null). `context` = aas paas ke lafz (ambiguity ke liye) */
export function resolveName(g: GeoData, text: string, context = ''): Resolved | null {
  const key = norm(text.replace(/^the\s+/i, '').replace(/[.,;:!?]+$/g, ''));
  const ctx = context.toLowerCase();
  if (!key) return null;
  // Washington — DC ya State
  if (key === 'washington') {
    if (/\b(state|seattle|olympia|spokane|puget)\b/.test(ctx)) { const f = featOf(g, 'state', 'Washington'); if (f) return { kind: 'state', name: 'Washington', place: placeOfFeat(f) }; }
    const p = GAZ.get('washington, d.c.')!;
    return { kind: 'place', name: p.name, place: p, ambiguous: /\b(white house|capitol|congress|senate|president|d\.?c\.?|federal)\b/.test(ctx) ? undefined : 'Washington (DC ya State?)' };
  }
  if (key === 'washington state') { const f = featOf(g, 'state', 'Washington'); if (f) return { kind: 'state', name: 'Washington', place: placeOfFeat(f) }; }
  if (key === 'georgia') {
    if (/\b(atlanta|state|peach|savannah|american|u\.s\.|usa)\b/.test(ctx)) { const f = featOf(g, 'state', 'Georgia'); if (f) return { kind: 'state', name: 'Georgia', place: placeOfFeat(f) }; }
    if (/\b(tbilisi|caucasus|russia|armenia|azerbaijan)\b/.test(ctx)) { const f = featOf(g, 'country', 'Georgia'); if (f) return { kind: 'country', name: 'Georgia', place: placeOfFeat(f) }; }
    const f = featOf(g, 'state', 'Georgia');
    if (f) return { kind: 'state', name: 'Georgia', place: placeOfFeat(f), ambiguous: 'Georgia (mulk ya US state?)' };
  }
  const gz = GAZ.get(key);
  if (gz) return { kind: 'place', name: gz.name, place: gz };
  const ca = COUNTRY_ALIASES[key];
  if (ca) { const f = featOf(g, 'country', ca); if (f) return { kind: 'country', name: placeOfFeat(f).name, place: placeOfFeat(f) }; }
  if (STATE_SET.has(key)) {
    const nm = STATE_NAMES.find((s) => s.toLowerCase() === key)!;
    if (key === 'new york') return { kind: 'place', name: 'New York', place: GAZ.get('new york')! }; // shehar behtar
    const f = featOf(g, 'state', nm);
    if (f) return { kind: 'state', name: nm, place: placeOfFeat(f) };
  }
  return null;
}
const STATE_NAMES_ARR = STATE_NAMES;
export { STATE_NAMES_ARR as STATE_LIST };
