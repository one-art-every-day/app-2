// history.js: "Past work". A list and calendar of sessions, weekly goal progress, and a detail page for each session.
import { get, getAll, getSetting, setSetting, del } from '../db.js';
import { esc, dayKey, weekStart, safeImage, toast, confirmDialog } from '../util.js';

const OUTPUT = { study: 'Study or sketch', finished: 'Finished piece', experiment: 'Experiment', partial: 'Partial or abandoned' };
const REF = { life: 'Life', photo: 'Photo', imagination: 'Imagination', master: 'Master work' };
const FLAG = { favorite: 'Favorite', redo: 'Redo this', sellable: 'Sellable potential' };
const fmtMins = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}`);
const parse = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const label = (k, o = { month: 'short', day: 'numeric' }) => parse(k).toLocaleDateString(undefined, o);
const sum = (list) => list.reduce((t, s) => t + (s.minutes || 0), 0);

export async function renderHistory(root) {
  const [sessions, exercises, startsOn, goal] = await Promise.all(
    [getAll('sessions'), getAll('exercises'), getSetting('week_starts_on'), getSetting('weekly_goal')]);
  const title = Object.fromEntries(exercises.map((e) => [e.id, e.title]));
  sessions.sort((a, b) => (a.date === b.date ? (a.created_at < b.created_at ? 1 : -1) : (a.date < b.date ? 1 : -1)));
  const week = sessions.filter((s) => s.date >= dayKey(weekStart(new Date(), startsOn)));
  let view = (await getSetting('history_view')) === 'calendar' ? 'calendar' : 'list';
  const now = new Date();
  let month = new Date(now.getFullYear(), now.getMonth(), 1), picked = null;

  const row = (s) => {
    const img = safeImage(s.photo);
    return `<a class="item" href="#/session/${encodeURIComponent(s.id)}">
      ${img ? `<img src="${img}" alt="" width="56" height="56">` : '<span class="ph" aria-hidden="true"></span>'}
      <span class="txt"><strong>${esc(s.exercise_id ? title[s.exercise_id] || 'Exercise' : 'Freeform session')}</strong>
      <span class="muted">${esc(label(s.date))}, ${s.minutes} min${s.satisfaction ? `, rated ${s.satisfaction}/5` : ''}</span></span></a>`;
  };

  root.innerHTML = `
    <h1>Progress</h1>
    <div class="card">
      <p class="role">This week</p>
      <progress max="${goal}" value="${Math.min(week.length, goal)}" aria-label="Sessions this week"></progress>
      <p>${week.length} of ${goal} sessions, ${fmtMins(sum(week))}</p>
      ${week.length >= goal ? '<p class="ok">Goal reached. Nice work!</p>' : ''}
      <p class="muted">${sessions.length} sessions, ${fmtMins(sum(sessions))} in all</p>
    </div>
    ${sessions.length ? `<div class="chips two" role="radiogroup" aria-label="View">
      <button class="chip" role="radio" data-view="list">List</button>
      <button class="chip" role="radio" data-view="calendar">Calendar</button></div>` : ''}
    <div id="view"></div>`;
  const box = root.querySelector('#view');

  function draw() {
    root.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.view === view)));
    if (!sessions.length) {
      box.innerHTML = '<div class="card"><p>No sessions yet.</p><p class="muted">Finish an exercise and it will show up here.</p></div>';
    } else if (view === 'list') {
      box.innerHTML = sessions.map(row).join('');
    } else {
      const byDay = {};
      sessions.forEach((s) => { const d = (byDay[s.date] ||= { n: 0, min: 0 }); d.n++; d.min += s.minutes || 0; });
      const y = month.getFullYear(), m = month.getMonth(), todayKey = dayKey();
      const lead = (month.getDay() - startsOn + 7) % 7, count = new Date(y, m + 1, 0).getDate();
      const names = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((_, i, a) => a[(i + startsOn) % 7]);
      let cells = '';
      for (let i = 0; i < lead; i++) cells += '<span></span>';
      for (let d = 1; d <= count; d++) {
        const k = dayKey(new Date(y, m, d)), info = byDay[k];
        const aria = `${label(k, { month: 'long', day: 'numeric' })}${info ? `, ${info.n} session${info.n === 1 ? '' : 's'}, ${info.min} minutes` : ''}`;
        cells += `<button class="day${info ? ' has' : ''}${k === todayKey ? ' today' : ''}" aria-pressed="${k === picked}" aria-label="${aria}" data-day="${k}">${d}</button>`;
      }
      const isNow = y === now.getFullYear() && m === now.getMonth();
      box.innerHTML = `
        <div class="calhead">
          <button class="ghost" data-nav="-1" aria-label="Previous month">&lsaquo;</button>
          <strong>${month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</strong>
          <button class="ghost" data-nav="1" aria-label="Next month" ${isNow ? 'disabled' : ''}>&rsaquo;</button>
        </div>
        <div class="cal">${names.map((n) => `<span class="wd" aria-hidden="true">${n}</span>`).join('')}${cells}</div>
        ${picked ? `<h2 id="daylist">${esc(label(picked, { weekday: 'long', month: 'short', day: 'numeric' }))}</h2>${
          sessions.filter((s) => s.date === picked).map(row).join('') || '<p class="muted">No sessions that day.</p>'}` : ''}`;
    }
  }
  root.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.view) { view = b.dataset.view; setSetting('history_view', view); }
    else if (b.dataset.nav) month = new Date(month.getFullYear(), month.getMonth() + Number(b.dataset.nav), 1);
    else if (b.dataset.day) {
      const day = sessions.filter((s) => s.date === b.dataset.day);
      if (day.length === 1) { location.hash = `#/session/${encodeURIComponent(day[0].id)}`; return; } // one session: open it
      picked = picked === b.dataset.day ? null : b.dataset.day; // several: list them below
    }
    else return;
    draw();
    box.querySelector('#daylist')?.scrollIntoView?.({ block: 'nearest' });
  };
  draw();
}

// One session in full: photo, details, notes, and a delete button.
export async function renderSession(root, id) {
  const s = await get('sessions', id);
  if (!s) { root.innerHTML = '<p><a href="#/history">Back to Progress</a></p><div class="card"><p>That session was not found.</p></div>'; return; }
  const ex = s.exercise_id ? await get('exercises', s.exercise_id) : null;
  const pnames = Object.fromEntries(((await getSetting('principles')) || []).map((p) => [p.id, p.label]));
  const img = safeImage(s.photo);
  const facts = [
    ['Rating', s.satisfaction ? `${s.satisfaction} of 5` : ''], ['Medium', s.medium], ['Subject', s.subject],
    ['Reference', REF[s.reference_mode]], ['What I made', OUTPUT[s.output_type]],
    ['Principles', (s.principles || []).map((p) => pnames[p] || p).join(', ')],
    ['Marked', [...(s.felt_learned ? ['Felt like I learned something'] : []), ...(s.flags || []).map((f) => FLAG[f]).filter(Boolean)].join(', ')],
  ].filter(([, v]) => v);
  root.innerHTML = `
    <p><a href="#/history">Back to Progress</a></p>
    <h1>${esc(ex ? ex.title : s.exercise_id ? 'Exercise' : 'Freeform session')}</h1>
    <p class="muted">${esc(label(s.date, { weekday: 'long', month: 'long', day: 'numeric' }))}, ${s.minutes} min</p>
    ${img ? `<img class="big" src="${img}" alt="Photo from this session">` : ''}
    <dl class="facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    ${s.notes ? `<h2>What I learned</h2><p class="notes">${esc(s.notes)}</p>` : ''}
    <button class="linkbtn danger" data-act="del">Delete this session</button>`;
  root.onclick = async (e) => {
    const b = e.target.closest('[data-act="del"]');
    if (!b) return;
    if (!(await confirmDialog({ title: 'Delete this session?', message: 'It will be removed from your history. This cannot be undone.', confirmText: 'Delete', danger: true }))) return;
    await del('sessions', id);
    toast('Session deleted');
    location.hash = '#/history';
  };
}
