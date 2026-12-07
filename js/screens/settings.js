// settings.js: weekly goal, first day of the week, and a plain-language note about storage.
import { getSetting, setSetting } from '../db.js';

export async function renderSettings(root) {
  let goal = await getSetting('weekly_goal'), startsOn = await getSetting('week_starts_on');
  const persisted = (await getSetting('persisted')) === true;
  const last = await getSetting('last_backup');
  const lastText = last ? `Last backup: ${Math.floor((Date.now() - new Date(last)) / 864e5)} days ago.` : 'No backup yet.';
  root.innerHTML = `
    <h1>Settings</h1>
    <h2>Weekly goal</h2>
    <p class="muted">A weekly target, not a daily streak.</p>
    <div class="stepper">
      <button class="ghost" data-act="dec" aria-label="Fewer sessions per week">&minus;</button>
      <output id="goal" aria-live="polite"></output>
      <button class="ghost" data-act="inc" aria-label="More sessions per week">+</button>
      <span class="muted">sessions per week</span>
    </div>
    <h2 id="w-l">Week starts on</h2>
    <div class="chips two" role="radiogroup" aria-labelledby="w-l">
      <button class="chip" role="radio" data-start="0">Sunday</button>
      <button class="chip" role="radio" data-start="1">Monday</button>
    </div>
    <h2>Exercises and routines</h2>
    <a class="btn secondary" href="#/library">Exercise library</a>
    <p class="muted">Browse, add, edit or retire exercises.</p>
    <a class="btn secondary" href="#/routines">Routines</a>
    <p class="muted">Ordered sets of exercises for one sitting.</p>
    <h2>Backup</h2>
    <a class="btn secondary" href="#/backup">Back up and restore</a>
    <p class="muted">${lastText}</p>
    <h2>Storage</h2>
    <div class="card"><p class="${persisted ? 'ok' : 'warn'}">${persisted ? 'Your data is protected.' : 'Your data is not guaranteed.'}</p>
      <p class="muted">${persisted ? 'Chrome will keep it when space runs low.'
        : 'Chrome may clear it if your phone runs low on space.'} Never use "Clear site data" for this app.</p></div>`;
  const paint = () => {
    root.querySelector('#goal').textContent = goal;
    root.querySelectorAll('[data-start]').forEach((b) => b.setAttribute('aria-checked', String(+b.dataset.start === startsOn)));
  };
  root.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.act) { goal = Math.min(14, Math.max(1, goal + (b.dataset.act === 'inc' ? 1 : -1))); setSetting('weekly_goal', goal); }
    else if (b.dataset.start) { startsOn = +b.dataset.start; setSetting('week_starts_on', startsOn); }
    paint();
  };
  paint();
}
