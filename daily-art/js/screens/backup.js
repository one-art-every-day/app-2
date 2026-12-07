// backup.js: back up everything to one file, and restore from one. Everything stays on your phone unless you share the file.
import { getAll, getSetting, setSetting, putMany, clear, cleanExercise, SCHEMA_VERSION } from '../db.js';
import { esc, dayKey, safeImage, confirmDialog } from '../util.js';

const TIERS = ['quick', 'short', 'session', 'deep'];
const OUTPUTS = ['study', 'finished', 'experiment', 'partial'];
const FLAGS = ['favorite', 'redo', 'sellable'];
const txt = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const arr = (v) => (Array.isArray(v) ? v : []);
const daysSince = (iso) => Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);

// ---------- Is a backup due? (used by the banner on Today) ----------
export async function backupDue() {
  const [last, sessions] = await Promise.all([getSetting('last_backup'), getAll('sessions')]);
  if (!sessions.length) return null;
  const from = last || sessions.map((s) => s.date).sort()[0]; // never backed up: count from the first session
  const days = daysSince(from);
  return days > 30 ? { days, never: !last } : null;
}

// ---------- Cleaning what we read from a file (a backup file is untrusted until checked) ----------
function cleanSession(x) {
  const minutes = Number(x?.minutes);
  if (!x || !txt(x.id, 80) || !/^\d{4}-\d{2}-\d{2}$/.test(x.date) || !(minutes >= 1 && minutes <= 600)) throw new Error('bad session');
  return { id: txt(x.id, 80), date: x.date, created_at: txt(x.created_at, 40) || x.date,
    exercise_id: txt(x.exercise_id, 80) || null, freeform: !txt(x.exercise_id, 80), time_tier: TIERS.includes(x.time_tier) ? x.time_tier : null,
    minutes: Math.round(minutes), medium: txt(x.medium, 60), subject: txt(x.subject, 120), reference_mode: txt(x.reference_mode, 20),
    principles: arr(x.principles).map((p) => txt(p, 40)).filter(Boolean).slice(0, 12), output_type: OUTPUTS.includes(x.output_type) ? x.output_type : 'study',
    satisfaction: Number.isInteger(x.satisfaction) && x.satisfaction >= 1 && x.satisfaction <= 5 ? x.satisfaction : null,
    felt_learned: x.felt_learned === true, flags: arr(x.flags).filter((f) => FLAGS.includes(f)), notes: txt(x.notes, 1000), photo: safeImage(x.photo) || null };
}
function cleanRoutine(x) {
  const items = arr(x?.items).filter((i) => txt(i?.exercise_id, 80) && TIERS.includes(i.tier)).map((i) => ({ exercise_id: txt(i.exercise_id, 80), tier: i.tier })).slice(0, 40);
  if (!x || !txt(x.id, 80) || !txt(x.name, 60) || !items.length) throw new Error('bad routine');
  return { id: txt(x.id, 80), name: txt(x.name, 60), items, created_at: txt(x.created_at, 40) };
}
function cleanSettings(o) {
  const out = {};
  if (!o || typeof o !== 'object') return out;
  if (Number.isInteger(o.weekly_goal) && o.weekly_goal >= 1 && o.weekly_goal <= 14) out.weekly_goal = o.weekly_goal;
  if (o.week_starts_on === 0 || o.week_starts_on === 1) out.week_starts_on = o.week_starts_on;
  if (Number.isInteger(o.seed_version) && o.seed_version >= 0 && o.seed_version < 1000) out.seed_version = o.seed_version;
  if ([20, 60, 90].includes(o.today_time)) out.today_time = o.today_time;
  if (['basic', 'plus', 'full'].includes(o.today_kit)) out.today_kit = o.today_kit;
  if (typeof o.timer_sound === 'boolean') out.timer_sound = o.timer_sound;
  if (['list', 'calendar'].includes(o.history_view)) out.history_view = o.history_view;
  if (Array.isArray(o.principles)) out.principles = o.principles.slice(0, 30).map((p) => ({ id: txt(p?.id, 40), label: txt(p?.label, 60) })).filter((p) => p.id && p.label);
  return out;
}
// Reads a backup file's text. Throws a plain-language message if it cannot be used.
export function parseBackup(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('That file is not a Daily Art backup.'); }
  if (!d || d.app !== 'daily-art' || !Array.isArray(d.sessions)) throw new Error('That file is not a Daily Art backup.');
  if (Number(d.schema_version) > SCHEMA_VERSION) throw new Error('That backup was made by a newer version of the app. Update the app first.');
  let skipped = 0;
  const keep = (list, fn) => { const m = new Map(); arr(list).forEach((x) => { try { const c = fn(x); m.set(c.id, c); } catch { skipped++; } }); return [...m.values()]; };
  return {
    exercises: keep(d.exercises, (x) => ({ ...cleanExercise(x), user_edited: x.user_edited === true, source: txt(x.source, 20) || undefined })),
    sessions: keep(d.sessions, cleanSession), routines: keep(d.routines, cleanRoutine),
    settings: cleanSettings(d.settings), skipped, exportedAt: txt(d.exported_at, 40),
  };
}
// mode: "merge" adds what is missing and keeps what is here. "replace" erases what is here first.
export async function applyBackup(p, mode) {
  const added = {};
  for (const [name, items] of [['exercises', p.exercises], ['sessions', p.sessions], ['routines', p.routines]]) {
    if (mode === 'replace') {
      if (name === 'exercises' && !items.length) continue; // never leave the app with no exercises
      await clear(name); await putMany(name, items); added[name] = items.length;
    } else {
      const have = new Set((await getAll(name)).map((r) => r.id));
      const fresh = items.filter((i) => !have.has(i.id));
      await putMany(name, fresh); added[name] = fresh.length;
    }
  }
  if (mode === 'replace') {
    for (const [k, v] of Object.entries(p.settings)) await setSetting(k, v);
    await setSetting('active_routine', null); await setSetting('active_session', null);
  }
  return added;
}

// ---------- Making a backup ----------
const KEEP = new Set(['weekly_goal', 'week_starts_on', 'principles', 'history_view', 'timer_sound', 'today_time', 'today_kit', 'seed_version']);
async function buildBackup() {
  const [exercises, sessions, routines, settings] = await Promise.all([getAll('exercises'), getAll('sessions'), getAll('routines'), getAll('settings')]);
  return { app: 'daily-art', schema_version: SCHEMA_VERSION, exported_at: new Date().toISOString(), exercises, sessions, routines,
    settings: Object.fromEntries(settings.filter((r) => KEEP.has(r.key)).map((r) => [r.key, r.value])) };
}
function download(file) {
  const url = URL.createObjectURL(file), a = document.createElement('a');
  a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
// Returns "shared", "downloaded" or "cancelled". Tries the Android share sheet first, then a plain download.
export async function exportBackup() {
  const text = JSON.stringify(await buildBackup()), name = `daily-art-backup-${dayKey()}.json`;
  // Some phones only allow text files in the share sheet, so we try both labels.
  const options = [new File([text], name, { type: 'application/json' }), new File([text], name, { type: 'text/plain' })];
  let how = 'downloaded';
  try {
    const file = options.find((f) => navigator.canShare?.({ files: [f] }));
    if (file) { await navigator.share({ files: [file], title: 'Daily Art backup' }); how = 'shared'; }
    else download(options[0]);
  } catch (err) {
    if (err.name === 'AbortError') return 'cancelled';
    download(options[0]);
  }
  await setSetting('last_backup', new Date().toISOString());
  return how;
}

// ---------- The screen ----------
export async function renderBackup(root) {
  const [last, persisted] = await Promise.all([getSetting('last_backup'), getSetting('persisted')]);
  const lastText = last ? `${new Date(last).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })} (${daysSince(last)} days ago)` : 'Never';
  const f = { mode: 'merge', parsed: null };
  root.innerHTML = `
    <p><a href="#/settings">Back to Settings</a></p>
    <h1>Backup and restore</h1>
    <div class="card"><p class="role">Last backup</p><p>${esc(lastText)}</p></div>
    <div class="card warnbox"><strong>Please read</strong>
      <p>Your art log lives only in this browser on this phone. Never use "Clear site data" or "Clear storage" for this app, or everything is erased.</p>
      <p class="muted">${persisted === true ? 'Chrome has promised to keep your data when space is low.' : 'Chrome has not promised to keep your data when space is low.'} A backup is your safety net.</p></div>
    <h2>Back up</h2>
    <p class="muted">One file with everything, including photos. Save it to Drive, email it to yourself, or keep it somewhere safe.</p>
    <button class="btn" data-act="export">Back up now</button>
    <p id="msg" class="ok" aria-live="polite"></p>
    <h2>Restore</h2>
    <p class="muted">Choose a backup file to see what is in it first.</p>
    <label class="btn secondary filebtn" for="bfile">Choose backup file</label>
    <input id="bfile" type="file" accept=".json,application/json,text/plain" class="sr">
    <div id="preview" aria-live="polite"></div>`;
  const $ = (s) => root.querySelector(s);

  function drawPreview() {
    const p = f.parsed;
    if (!p) { $('#preview').innerHTML = ''; return; }
    const photos = p.sessions.filter((s) => s.photo).length;
    $('#preview').innerHTML = `<div class="card"><p class="role">This backup</p>
      <p>${p.sessions.length} sessions (${photos} with photos)</p><p>${p.exercises.length} exercises, ${p.routines.length} routines</p>
      <p class="muted">${p.exportedAt ? `Made on ${esc(new Date(p.exportedAt).toLocaleDateString())}.` : ''}</p>
      ${p.skipped ? `<p class="warn">${p.skipped} damaged item${p.skipped === 1 ? '' : 's'} will be skipped.</p>` : ''}
      <p class="sub">How should it be added?</p>
      <div class="tags" role="radiogroup" aria-label="How to restore">
        <button class="tag" role="radio" aria-checked="${f.mode === 'merge'}" data-mode="merge">Merge</button>
        <button class="tag" role="radio" aria-checked="${f.mode === 'replace'}" data-mode="replace">Replace</button></div>
      <p class="muted">${f.mode === 'merge' ? 'Keeps what is here and adds anything missing.' : 'Erases what is here and uses this file instead.'}</p>
      <button class="btn" data-act="restore">Restore</button></div>`;
  }
  root.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.mode) { f.mode = b.dataset.mode; drawPreview(); }
    else if (b.dataset.act === 'export') {
      b.disabled = true;
      try {
        const how = await exportBackup();
        $('#msg').textContent = how === 'cancelled' ? 'Cancelled. Nothing was saved.'
          : how === 'shared' ? 'Backup shared. Keep that file somewhere safe.' : 'Backup downloaded. Look in your Downloads folder.';
        $('#msg').className = how === 'cancelled' ? 'muted' : 'ok';
      } catch (err) { $('#msg').textContent = `Could not back up: ${err.message}`; $('#msg').className = 'warn'; }
      b.disabled = false;
    } else if (b.dataset.act === 'restore') {
      const p = f.parsed;
      if (f.mode === 'replace' && !(await confirmDialog({ title: 'Replace everything on this phone?',
        message: `This erases the ${(await getAll('sessions')).length} sessions here and uses the file's ${p.sessions.length} instead. It cannot be undone. Tip: back up first if you are unsure.`,
        confirmText: 'Replace', danger: true }))) return;
      b.disabled = true;
      const added = await applyBackup(p, f.mode);
      $('#preview').innerHTML = `<div class="card"><p class="ok">Restored.</p><p>${added.sessions} sessions, ${added.exercises} exercises and ${added.routines} routines ${f.mode === 'merge' ? 'added' : 'now in the app'}.</p>
        <button class="btn" data-act="finish">Go to Today</button></div>`;
    } else if (b.dataset.act === 'finish') { location.hash = '#/today'; location.reload(); } // reload so every screen starts fresh
  };
  root.onchange = async (e) => {
    if (e.target.id !== 'bfile' || !e.target.files[0]) return;
    const file = e.target.files[0];
    f.parsed = null;
    try {
      if (file.size > 250e6) throw new Error('That file is too large to be a backup.');
      f.parsed = parseBackup(await file.text());
      drawPreview();
    } catch (err) { $('#preview').innerHTML = `<p class="warn">${esc(err.message)}</p>`; }
    e.target.value = '';
  };
}
