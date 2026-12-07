// today.js: the Today screen. A call to action, one main suggestion, two other choices, and a quick start.
// (While an exercise is running, the app shows that exercise here instead. See app.js.)
import { getAll, getSetting, setSetting } from '../db.js';
import { esc } from '../util.js';
import { suggest, TIME_OPTIONS, TIME_LABEL } from '../suggest.js';
import { routineMeta } from './routines.js';
import { backupDue } from './backup.js';

const KIT = { basic: ['Basic', 'Pen and pencil'], plus: ['Basic+', 'Plus color, watercolor, digital'], full: ['Full', 'Everything, acrylic and oil too'] };
const ROLE = { gap: 'Suggested practice', familiar: 'Familiar favorite', play: 'Play', other: 'Another option' };
const QUICK_ID = 'sketch-surroundings'; // the quick start is always offered, so it is left out of the suggestions

export async function renderToday(root) {
  const [exercises, sessions, principles, routines, run, due] = await Promise.all([getAll('exercises'), getAll('sessions'),
    getSetting('principles'), getAll('routines'), getSetting('active_routine'), backupDue()]);
  const names = Object.fromEntries((principles || []).map((p) => [p.id, p.label.split(/ \/ | and /i)[0].toLowerCase()]));
  const exMap = Object.fromEntries(exercises.map((e) => [e.id, e]));
  // Your last choices are remembered. Older versions called the smallest kit "travel".
  const savedTime = await getSetting('today_time');
  const savedKit = (await getSetting('today_kit')) === 'travel' ? 'basic' : await getSetting('today_kit');
  const st = { time: TIME_OPTIONS.includes(savedTime) ? savedTime : 20, kit: KIT[savedKit] ? savedKit : 'plus', shown: [], open: false };

  const quick = exMap[QUICK_ID]?.status === 'active' ? exMap[QUICK_ID] : null;
  const quickTier = quick && ['quick', 'short', 'session', 'deep'].find((t) => quick.time_tiers[t]);
  const current = run && routines.find((r) => r.id === run.routine_id);
  const date = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

  root.innerHTML = `
    ${due ? `<a class="card warnbox" href="#/backup"><strong>Time for a backup</strong>
      <span class="muted">${due.never ? "You haven't backed up yet." : `Last backup was ${due.days} days ago.`} Tap to back up.</span></a>` : ''}
    <h1>Get creative today</h1>
    <p class="muted">${esc(date)}</p>
    ${current && run.index < current.items.length ? `<a class="card" href="#/routine/${encodeURIComponent(current.id)}"><strong>Routine in progress</strong>
      <span class="muted">${esc(current.name)}, step ${run.index + 1} of ${current.items.length}. Tap to continue.</span></a>` : ''}
    <div class="prefs"><p id="summary"></p><button class="linkbtn" data-act="adjust" aria-expanded="false">Change</button></div>
    <div id="pickers" hidden>
      <h2 id="t-label">Time</h2>
      <div class="chips" role="radiogroup" aria-labelledby="t-label">
        ${TIME_OPTIONS.map((t) => `<button class="chip" role="radio" data-time="${t}"><span>${TIME_LABEL[t]}</span><small>min</small></button>`).join('')}
      </div>
      <h2 id="k-label">Supplies</h2>
      <div class="chips" role="radiogroup" aria-labelledby="k-label">
        ${Object.entries(KIT).map(([k, v]) => `<button class="chip" role="radio" data-kit="${k}">${v[0]}</button>`).join('')}
      </div>
      <p id="kit-note" class="muted"></p>
    </div>
    ${sessions.length ? '' : '<p class="muted">No sessions yet, so picks are random.</p>'}
    <div id="picks" aria-live="polite"></div>
    <button class="btn secondary spaced" data-act="shuffle">Shuffle all options</button>
    ${quick ? `<h2>Quick start</h2><a class="item" href="#/exercise/${encodeURIComponent(quick.id)}/${quickTier}"><span class="txt">
      <strong>${esc(quick.title)}</strong><span class="muted">${quick.time_tiers[quickTier].minutes} min, any paper</span></span></a>` : ''}
    <a class="btn secondary spaced" href="#/freeform">Freeform session</a>
    ${routines.length ? `<h2>Routines</h2>${[...routines].sort((a, b) => a.name.localeCompare(b.name)).map((r) =>
      `<a class="item" href="#/routine/${encodeURIComponent(r.id)}"><span class="txt"><strong>${esc(r.name)}</strong>
       <span class="muted">${esc(routineMeta(r, exMap))}</span></span></a>`).join('')}` : ''}`;
  const $ = (s) => root.querySelector(s);

  const parts = (s) => {
    const x = s.exercise, media = x.media.includes('any') ? 'any medium' : x.media.join(' or ');
    return { href: `#/exercise/${encodeURIComponent(x.id)}/${s.tier}`, meta: `${s.minutes} min, ${esc(media)}`, title: esc(x.title), why: esc(s.reason) };
  };
  const hero = (s) => { const p = parts(s); return `<article class="hero"><p class="role">${ROLE[s.role]}</p><h2>${p.title}</h2>
    <p class="muted">${p.meta}</p><p class="why">${p.why}</p><a class="btn" href="${p.href}">Start</a></article>`; };
  const small = (s) => { const p = parts(s); return `<article class="pick ${s.role}"><p class="role">${ROLE[s.role]}</p><h3>${p.title}</h3>
    <p class="muted">${p.meta}</p><p class="why">${p.why}</p><a class="btn secondary" href="${p.href}">Start</a></article>`; };

  function update(shuffle) {
    $('#summary').innerHTML = `<strong>${TIME_LABEL[st.time]} min</strong> with <strong>${KIT[st.kit][0]}</strong> supplies`;
    root.querySelectorAll('[data-time]').forEach((b) => b.setAttribute('aria-checked', String(+b.dataset.time === st.time)));
    root.querySelectorAll('[data-kit]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.kit === st.kit)));
    $('#kit-note').textContent = KIT[st.kit][1];
    st.shown = suggest({ exercises, sessions, names, time: st.time, kit: st.kit, omit: [QUICK_ID],
      exclude: shuffle ? st.shown.map((s) => s.exercise.id) : [] });
    const [main, ...rest] = st.shown;
    $('#picks').innerHTML = main ? hero(main) + (rest.length ? `<h2>Or try</h2>${rest.map(small).join('')}` : '')
      : '<div class="card"><p>Nothing fits that time and those supplies yet.</p><p class="muted">Try more time or more supplies.</p></div>';
  }

  root.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.act === 'adjust') {
      st.open = !st.open;
      $('#pickers').hidden = !st.open; b.textContent = st.open ? 'Done' : 'Change'; b.setAttribute('aria-expanded', String(st.open));
    } else if (b.dataset.time) { st.time = +b.dataset.time; setSetting('today_time', st.time); update(false); }
    else if (b.dataset.kit) { st.kit = b.dataset.kit; setSetting('today_kit', st.kit); update(false); }
    else if (b.dataset.act === 'shuffle') update(true);
  };
  update(false);
}
