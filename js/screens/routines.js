// routines.js: a routine is an ordered list of exercises. You run it one step at a time, and each step is a normal session
// (timer, then the quick log). Starting a single exercise on its own is always possible too.
import { get, getAll, getSetting, setSetting, put, del } from '../db.js';
import { esc, uid, toast, confirmDialog } from '../util.js';

const TIERS = ['quick', 'short', 'session', 'deep'];
const tiersOf = (ex) => TIERS.filter((t) => ex.time_tiers[t]);
const byTitle = (a, b) => a.title.localeCompare(b.title);
const enc = encodeURIComponent;
const notFound = (root) => { root.innerHTML = '<p><a href="#/routines">Back to routines</a></p><div class="card"><p>That routine was not found.</p></div>'; };

// "3 exercises, about 70 min"
export const routineMeta = (r, map) => {
  const m = r.items.reduce((t, it) => t + (map[it.exercise_id]?.time_tiers[it.tier]?.minutes || 0), 0);
  return `${r.items.length} exercise${r.items.length === 1 ? '' : 's'}, about ${m} min`;
};

// Called after a session is saved. If it was the routine's current step, move on to the next one.
export async function afterLog(exerciseId) {
  const run = await getSetting('active_routine');
  if (!run) return {};
  const r = await get('routines', run.routine_id);
  if (!r) { await setSetting('active_routine', null); return {}; }
  if (!exerciseId || r.items[run.index]?.exercise_id !== exerciseId) return {}; // a one-off session leaves the routine as it was
  if (run.index + 1 >= r.items.length) {
    await setSetting('active_routine', null);
    return { msg: `Routine complete: ${r.name}. Great work!`, hash: '#/today' };
  }
  await setSetting('active_routine', { ...run, index: run.index + 1 });
  return { msg: 'Session saved. On to the next one.', hash: `#/routine/${enc(r.id)}` };
}

// ---------- List ----------
export async function renderRoutines(root) {
  const [rs, exs] = await Promise.all([getAll('routines'), getAll('exercises')]);
  const map = Object.fromEntries(exs.map((e) => [e.id, e]));
  rs.sort((a, b) => a.name.localeCompare(b.name));
  root.innerHTML = `
    <p><a href="#/settings">Back to Settings</a></p>
    <h1>Routines</h1>
    <p class="muted">An ordered set of exercises for one sitting.</p>
    <a class="btn" href="#/routinedit/new">New routine</a>
    ${rs.map((r) => `<div class="card"><strong>${esc(r.name)}</strong><p class="muted">${esc(routineMeta(r, map))}</p>
      <div class="actions"><a class="btn" href="#/routine/${enc(r.id)}">Start</a><a class="btn secondary" href="#/routinedit/${enc(r.id)}">Edit</a></div></div>`).join('')
      || '<div class="card"><p>No routines yet.</p><p class="muted">Make one, for example a 20-minute warm-up.</p></div>'}`;
}

// ---------- Create or edit ----------
export async function renderRoutineEdit(root, id) {
  const r0 = id && id !== 'new' ? await get('routines', id) : null;
  if (id && id !== 'new' && !r0) return notFound(root);
  const exs = await getAll('exercises');
  const map = Object.fromEntries(exs.map((e) => [e.id, e]));
  const pool = exs.filter((e) => e.status === 'active').sort(byTitle);
  const r = { id: r0?.id || `routine-${uid().slice(0, 8)}`, items: (r0?.items || []).map((i) => ({ ...i })) };
  root.innerHTML = `
    <p><a href="#/routines">Back to routines</a></p>
    <h1>${r0 ? 'Edit routine' : 'New routine'}</h1>
    <label for="name">Name</label><input id="name" type="text" maxlength="60" value="${esc(r0?.name || '')}">
    <h2>Exercises, in order</h2>
    <div id="steps"></div>
    <label for="add">Add an exercise</label>
    <div class="addrow"><select id="add">${pool.map((e) => `<option value="${esc(e.id)}">${esc(e.title)}</option>`).join('')}</select>
      <button class="btn secondary" data-act="add">Add</button></div>
    <p id="err" class="warn" aria-live="assertive"></p>
    <div class="donebar"><button class="btn" data-act="save">Save routine</button></div>
    ${r0 ? '<button class="linkbtn danger" data-act="del">Delete this routine</button>' : ''}`;
  const $ = (s) => root.querySelector(s);

  function draw() {
    $('#steps').innerHTML = r.items.map((it, i) => {
      const ex = map[it.exercise_id];
      if (!ex) return `<div class="step"><strong>${i + 1}. Missing exercise</strong><div class="ctl"><button class="ghost" data-rm="${i}" aria-label="Remove">&times;</button></div></div>`;
      return `<div class="step"><strong>${i + 1}. ${esc(ex.title)}</strong><div class="ctl">
        <select data-i="${i}" aria-label="Length for ${esc(ex.title)}">${tiersOf(ex).map((t) =>
          `<option value="${t}"${t === it.tier ? ' selected' : ''}>${ex.time_tiers[t].minutes} min</option>`).join('')}</select>
        <button class="ghost" data-up="${i}" aria-label="Move up"${i === 0 ? ' disabled' : ''}>&uarr;</button>
        <button class="ghost" data-down="${i}" aria-label="Move down"${i === r.items.length - 1 ? ' disabled' : ''}>&darr;</button>
        <button class="ghost" data-rm="${i}" aria-label="Remove">&times;</button></div></div>`;
    }).join('') || '<p class="muted">Nothing yet. Add an exercise below.</p>';
  }
  const fail = (m) => { $('#err').textContent = m; };
  let armed = false;

  root.onchange = (e) => { if (e.target.dataset.i !== undefined) r.items[+e.target.dataset.i].tier = e.target.value; };
  root.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset, swap = (i, j) => { [r.items[i], r.items[j]] = [r.items[j], r.items[i]]; };
    if (d.up !== undefined) swap(+d.up, +d.up - 1);
    else if (d.down !== undefined) swap(+d.down, +d.down + 1);
    else if (d.rm !== undefined) r.items.splice(+d.rm, 1);
    else if (d.act === 'add') {
      const ex = map[$('#add').value];
      if (ex) r.items.push({ exercise_id: ex.id, tier: tiersOf(ex)[0] });
    } else if (d.act === 'save') {
      const name = $('#name').value.trim();
      if (!name) { fail('Please give the routine a name.'); $('#name').focus(); return; }
      const items = r.items.filter((i) => map[i.exercise_id]).map((i) => ({ exercise_id: i.exercise_id, tier: i.tier }));
      if (!items.length) { fail('Please add at least one exercise.'); return; }
      b.disabled = true;
      await put('routines', { id: r.id, name: name.slice(0, 60), items, created_at: r0?.created_at || new Date().toISOString() });
      toast('Routine saved'); location.hash = '#/routines'; return;
    } else if (d.act === 'del') {
      if (!(await confirmDialog({ title: 'Delete this routine?', message: 'Your past sessions are not affected.', confirmText: 'Delete', danger: true }))) return;
      await del('routines', r.id);
      if ((await getSetting('active_routine'))?.routine_id === r.id) await setSetting('active_routine', null);
      toast('Routine deleted'); location.hash = '#/routines'; return;
    } else return;
    draw();
  };
  draw();
}

// ---------- Run ----------
export async function renderRoutineRun(root, id) {
  const r = await get('routines', id);
  if (!r) return notFound(root);
  const map = Object.fromEntries((await getAll('exercises')).map((e) => [e.id, e]));
  let run = await getSetting('active_routine');
  const mine = () => run && run.routine_id === r.id;

  async function draw() {
    if (mine() && run.index >= r.items.length) { // finished (or the routine was shortened)
      await setSetting('active_routine', null); toast(`Routine complete: ${r.name}. Great work!`); location.hash = '#/today'; return;
    }
    const rows = r.items.map((it, i) => {
      const ex = map[it.exercise_id], st = mine() ? (i < run.index ? 'done' : i === run.index ? 'now' : '') : '';
      return `<li class="rstep ${st}"><span class="rt">${esc(ex ? ex.title : 'Missing exercise')}</span>
        <span class="muted">${ex?.time_tiers[it.tier]?.minutes ?? '?'} min</span>${st === 'done' ? '<span class="badge">Done</span>' : st === 'now' ? '<span class="badge now">Next</span>' : ''}</li>`;
    }).join('');
    let controls;
    if (mine()) {
      const cur = r.items[run.index], ex = map[cur.exercise_id];
      controls = `${ex ? `<a class="btn" href="#/exercise/${enc(ex.id)}/${esc(cur.tier)}">Start: ${esc(ex.title)}</a>`
        : '<div class="card"><p>This exercise is no longer available.</p></div>'}
        <button class="btn secondary spaced" data-act="skip">Skip this one</button>
        <button class="linkbtn danger" data-act="end">End routine</button>`;
    } else {
      controls = `${run ? '<p class="muted">You have another routine in progress. Starting this one replaces it.</p>' : ''}
        <button class="btn" data-act="begin">${run ? 'Start this one instead' : 'Start routine'}</button>`;
    }
    root.innerHTML = `<p><a href="#/today">Back to Home</a></p><h1>${esc(r.name)}</h1>
      <p class="muted">${esc(routineMeta(r, map))}</p><ol class="rsteps">${rows}</ol>${controls}`;
  }
  root.onclick = async (e) => {
    const act = e.target.closest('button')?.dataset.act;
    if (act === 'begin') run = { routine_id: r.id, index: 0 };
    else if (act === 'skip') run = { ...run, index: run.index + 1 };
    else if (act === 'end') run = null;
    else return;
    await setSetting('active_routine', run);
    draw();
  };
  draw();
}
