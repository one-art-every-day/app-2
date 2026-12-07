// db.js: our own tiny wrapper around the phone's built-in database (IndexedDB). No libraries.
export const DB_NAME = 'daily-art';
export const SCHEMA_VERSION = 1;

// MIGRATIONS: step N upgrades the database from version N-1 to N. To change the structure later,
// add a new step at the end and raise SCHEMA_VERSION. Never edit old steps. Existing data is kept.
const MIGRATIONS = {
  1(db) {
    db.createObjectStore('exercises', { keyPath: 'id' });
    db.createObjectStore('sessions', { keyPath: 'id' }).createIndex('date', 'date');
    db.createObjectStore('routines', { keyPath: 'id' });
    db.createObjectStore('settings', { keyPath: 'key' });
  },
};

let dbPromise;
export function openDB() {
  dbPromise ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, SCHEMA_VERSION);
    req.onupgradeneeded = (e) => {
      for (let v = e.oldVersion + 1; v <= SCHEMA_VERSION; v++) MIGRATIONS[v](req.result, req.transaction);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

// Runs one database action and waits until it is safely saved.
async function run(store, mode, action) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = action(tx.objectStore(store));
    tx.oncomplete = () => resolve(req && req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
export const getAll = (s) => run(s, 'readonly', (o) => o.getAll());
export const get = (s, key) => run(s, 'readonly', (o) => o.get(key));
export const put = (s, item) => run(s, 'readwrite', (o) => o.put(item));
export const del = (s, key) => run(s, 'readwrite', (o) => o.delete(key));
export const clear = (s) => run(s, 'readwrite', (o) => o.clear());
export const count = (s) => run(s, 'readonly', (o) => o.count());
export async function putMany(s, items) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(s, 'readwrite');
    items.forEach((i) => tx.objectStore(s).put(i));
    tx.oncomplete = () => resolve(items.length);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

// Settings are simple name/value pairs, with defaults.
const DEFAULTS = { weekly_goal: 4, week_starts_on: 0, last_backup: null, seed_version: 0, principles: [] };
export async function getSetting(key) {
  const row = await get('settings', key);
  return row ? row.value : DEFAULTS[key];
}
export const setSetting = (key, value) => put('settings', { key, value });

// Cleans an exercise from a file we do not fully trust (the seed file, or an imported pack).
// Keeps only known fields, trims text, caps lengths, and rejects anything unusable.
const str = (v, max = 400) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const strs = (v, max = 12) => (Array.isArray(v) ? v.map((s) => str(s)).filter(Boolean).slice(0, max) : []);
export function cleanExercise(x) {
  if (!x || !str(x.id, 80) || !str(x.title, 120)) throw new Error('Each exercise needs an id and a title.');
  const tiers = {};
  for (const t of ['quick', 'short', 'session', 'deep']) {
    const v = x.time_tiers?.[t];
    if (v && Number.isFinite(v.minutes)) {
      tiers[t] = { minutes: Math.min(Math.max(Math.round(v.minutes), 1), 600), instruction: str(v.instruction) };
    }
  }
  if (!Object.keys(tiers).length) throw new Error(`"${x.title}" needs at least one time tier.`);
  // Supplies needed: basic (pen, pencil), plus (adds colored pencil, watercolor, digital) or full (everything).
  const kit = ['basic', 'plus', 'full'].includes(x.kit) ? x.kit : x.travel_friendly === true ? 'basic' : 'full';
  return {
    id: str(x.id, 80), title: str(x.title, 120), description: str(x.description), hook: str(x.hook, 60),
    steps: strs(x.steps, 6), type: str(x.type, 40), subjects: strs(x.subjects), media: strs(x.media),
    time_tiers: tiers, kit, travel_friendly: kit === 'basic', materials_needed: strs(x.materials_needed),
    reference_mode: str(x.reference_mode, 20), subject_prompt: str(x.subject_prompt),
    principles: (Array.isArray(x.principles) ? x.principles : [])
      .map((p) => ({ id: str(p?.id, 40), weight: Math.min(Math.max(Number(p?.weight) || 0, 0), 1) }))
      .filter((p) => p.id).slice(0, 6),
    difficulty: [1, 2, 3].includes(x.difficulty) ? x.difficulty : 1,
    tags: strs(x.tags), status: x.status === 'retired' ? 'retired' : 'active',
  };
}

// Loads the starter exercises. Runs on first start, and again whenever the seed file's "version" goes up.
// Exercises you have edited yourself (user_edited: true) are never overwritten.
export async function seedIfNeeded() {
  const pack = await (await fetch('data/seed-exercises.json')).json();
  if ((await getSetting('seed_version')) >= pack.version) return false;
  const have = Object.fromEntries((await getAll('exercises')).map((e) => [e.id, e]));
  await setSetting('principles', pack.principles.map((p) => ({ id: str(p.id, 40), label: str(p.label, 60) })));
  await putMany('exercises', pack.exercises.map(cleanExercise).filter((e) => !have[e.id]?.user_edited));
  await setSetting('seed_version', pack.version);
  return true;
}
