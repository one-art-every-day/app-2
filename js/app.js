// app.js: starts the app and switches between screens using the page address (#/today, #/exercise/...).
import { openDB, seedIfNeeded, setSetting } from './db.js';
import { esc } from './util.js';
import { renderToday } from './screens/today.js';
import { initSession, getSession, onSessionChange } from './session.js';
import { renderBackup } from './screens/backup.js';
import { renderHistory, renderSession } from './screens/history.js';
import { renderLibrary, renderLibEdit } from './screens/library.js';
import { renderRoutines, renderRoutineEdit, renderRoutineRun } from './screens/routines.js';
import { renderSettings } from './screens/settings.js';
import { renderLog } from './screens/log.js';
import { renderExercise } from './screens/exercise.js';

const app = document.getElementById('app');
let cleanup = null; // set by a screen that needs tidying up when you leave it (like the timer)

async function route() {
  const [, page, id, tier, mins] = location.hash.split('/');
  cleanup?.(); cleanup = null;
  app.onclick = null; app.onchange = null;
  // Highlight the matching tab. The bar is hidden while you fill in a log, so nothing covers the Save button.
  const tab = { history: 'history', session: 'history', settings: 'settings', library: 'settings', libedit: 'settings', routines: 'settings', routinedit: 'settings', backup: 'settings' }[page] || 'home';
  document.querySelectorAll('#nav a').forEach((a) => (a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  document.getElementById('nav').hidden = page === 'log' || page === 'freeform';
  try {
    if (page === 'exercise') cleanup = await renderExercise(app, decodeURIComponent(id || ''), tier);
    else if (page === 'log') await renderLog(app, decodeURIComponent(id || ''), tier, mins);
    else if (page === 'freeform') await renderLog(app, '', '', '');
    else if (page === 'history') await renderHistory(app);
    else if (page === 'session') await renderSession(app, decodeURIComponent(id || ''));
    else if (page === 'library') await renderLibrary(app);
    else if (page === 'libedit') await renderLibEdit(app, decodeURIComponent(id || ''));
    else if (page === 'routines') await renderRoutines(app);
    else if (page === 'routinedit') await renderRoutineEdit(app, decodeURIComponent(id || ''));
    else if (page === 'routine') await renderRoutineRun(app, decodeURIComponent(id || ''));
    else if (page === 'backup') await renderBackup(app);
    else if (page === 'settings') await renderSettings(app);
    else if (getSession()) cleanup = await renderExercise(app, getSession().id, getSession().tier); // Today shows your exercise while one is running
    else await renderToday(app);
    window.scrollTo(0, 0);
  } catch (err) {
    app.innerHTML = `<h1>Daily Art</h1><div class="card"><p class="warn">Something went wrong.</p><p class="muted">${esc(err.message)}</p></div>`;
  }
}

async function start() {
  try {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
    await openDB();
    await seedIfNeeded();
    await initSession(); // brings back a session that was running when the app closed
    // When a session starts or ends, refresh the Today screen if that is where you are.
    onSessionChange(() => { const p = location.hash.split('/')[1]; if (!p || p === 'today') route(); });
    // Ask Chrome not to clear our data when space is low, and remember its answer for the Backup screen.
    if (navigator.storage?.persist) await setSetting('persisted', await navigator.storage.persist());
    addEventListener('hashchange', route);
    await route();
  } catch (err) {
    app.innerHTML = `<h1>Daily Art</h1><div class="card"><p class="warn">Something went wrong starting the app.</p><p class="muted">${esc(err.message)}</p></div>`;
  }
}
start();
