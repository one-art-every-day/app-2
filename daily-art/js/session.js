// session.js: the active exercise session (timer). It is shown in two ways:
//  - as the header of the exercise page: title, then dot, time, Start/Finish, and a "..." menu.
//    The header keeps the same shape before, during and after a session, so nothing on the page jumps.
//  - as a slim bar on every other screen: dot, name, time, pause. Tap it to return to the exercise.
// The session is saved in the database, so it survives closing the app or reloading the page.
import { getSetting, setSetting } from './db.js';
import { esc, confirmDialog, toast } from './util.js';

const svg = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON = {
  play: svg('M8 5v14l11-7z'), pause: svg('M6 5h4v14H6zM14 5h4v14h-4z'),
  reset: svg('M12 5V2L7 6l5 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z'),
  more: svg('M6 10c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm12 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm-6 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z'),
  volOn: svg('M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z'),
  volOff: svg('M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z'),
};
const fmt = (ms) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

// s is the active session, or null: { id, title, tier, minutes, base, since, running, fired }
// base = time already counted; since = when the timer last started. Together they give an accurate clock.
let s = null, sound = true, menuOpen = false;
let pageSlot = null, pageInfo = null, pageState; // the exercise page header, while that page is showing
let tickId = null, wake = null, audio = null;
const listeners = new Set();
const banner = () => document.getElementById('banner');
const elapsed = () => s.base + (s.running ? Date.now() - s.since : 0);
const target = () => s.minutes * 60000;
const save = () => setSetting('active_session', s);
const hereNow = () => !!(s && pageSlot && s.id === pageInfo.id); // is the running exercise the one on screen?

export const getSession = () => s;
export const onSessionChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

// Sound: a short three-beep chime made in code (no file, no permission). Needs a tap first, which Start provides.
function ensureAudio() {
  try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume?.(); } catch { /* sound is optional */ }
}
function chime() {
  if (!audio || !sound) return;
  const t0 = audio.currentTime;
  [0, 0.35, 0.7].forEach((d) => {
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = 880; o.connect(g); g.connect(audio.destination);
    g.gain.setValueAtTime(0.0001, t0 + d);
    g.gain.exponentialRampToValueAtTime(0.3, t0 + d + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.25);
    o.start(t0 + d); o.stop(t0 + d + 0.3);
  });
}
// Keeps the screen on while the timer runs (no permission prompt).
async function keepAwake(on) {
  try {
    if (on) wake ||= await navigator.wakeLock?.request('screen');
    else { await wake?.release(); wake = null; }
  } catch { wake = null; }
}
function setTicking(on) {
  clearInterval(tickId); tickId = null;
  if (on) tickId = setInterval(tick, 250);
}

// ---------- The two views ----------
const pageHtml = (title) => `
  <div class="phead" role="group" aria-label="Exercise timer">
    <h1 class="ptitle">${esc(title)}</h1>
    <div class="row ctl">
      <span class="dot" aria-hidden="true"></span>
      <span class="bclock" role="timer" aria-live="off"></span>
      <span class="spacer"></span>
      <button class="btn icon" data-sact="toggle" hidden></button>
      <button class="btn fin" data-sact="main"></button>
      <button class="ghost" data-sact="menu" aria-haspopup="true" aria-expanded="false" aria-label="More options">${ICON.more}</button>
    </div>
    <div class="menu" hidden>
      <div class="m-ready"><button data-sact="lognotime">Log without timing</button></div>
      <div class="m-run" hidden>
        <button data-sact="reset">${ICON.reset}<span>Restart timer</span></button>
        <button data-sact="mute"></button>
        <button class="danger" data-sact="stop">Stop and discard</button>
      </div>
    </div>
    <span class="sr live" aria-live="polite"></span>
  </div>`;
const miniHtml = () => `
  <section class="bar" data-sid="${esc(s.id)}" aria-label="Exercise in progress">
    <div class="row">
      <button class="open" data-sact="open">
        <span class="dot" aria-hidden="true"></span>
        <span class="bname">${esc(s.title)}</span>
        <span class="bclock" role="timer" aria-live="off"></span>
        <span class="sr">Open exercise.</span>
      </button>
      <button class="btn icon" data-sact="toggle"></button>
    </div>
    <span class="sr live" aria-live="polite"></span>
  </section>`;

// Decides which views exist (the mini bar is hidden while the running exercise's own page is showing), then draws them.
function render() {
  const wantMini = !!s && !hereNow(), bar = banner().firstElementChild;
  if (!wantMini) banner().innerHTML = '';
  else if (!bar || bar.dataset.sid !== s.id) banner().innerHTML = miniHtml();
  draw();
}
function timeText() { const left = target() - elapsed(); return left >= 0 ? fmt(left) : `+${fmt(-left)}`; }
// Updates only what changed, so nothing is rebuilt and buttons keep their focus.
function draw() {
  if (pageSlot) drawPage();
  if (s && banner().firstElementChild) drawMini();
}
function drawPage() {
  const root = pageSlot, q = (x) => root.querySelector(x), here = hereNow(), busy = !!s && !here;
  const left = here ? target() - elapsed() : pageInfo.minutes * 60000;
  root.classList.toggle('ready', !here);
  root.classList.toggle('running', here && s.running);
  root.classList.toggle('paused', here && !s.running);
  root.classList.toggle('over', here && left < 0);
  q('.bclock').textContent = here ? timeText() : fmt(left); // before starting: the planned length
  const main = q('[data-sact="main"]');
  main.textContent = here ? 'Finish' : 'Start';
  main.disabled = busy; // another exercise is already running
  const pause = q('[data-sact="toggle"]');
  pause.hidden = !here;
  if (here) {
    const [icon, word] = s.running ? ['pause', 'Pause'] : elapsed() > 0 ? ['play', 'Resume'] : ['play', 'Start'];
    pause.innerHTML = ICON[icon]; pause.setAttribute('aria-label', `${word} timer`); pause.classList.toggle('pausing', s.running);
  }
  q('.menu').hidden = !menuOpen;
  q('[data-sact="menu"]').setAttribute('aria-expanded', String(menuOpen));
  q('.m-ready').hidden = here; q('.m-run').hidden = !here;
  q('[data-sact="mute"]').innerHTML = `${sound ? ICON.volOn : ICON.volOff}<span>${sound ? 'Mute sound' : 'Unmute sound'}</span>`;
  if (pageState !== undefined && pageState !== here) { // a quick fade when Start becomes Finish (skipped if motion is reduced)
    for (const sel of ['[data-sact="main"]', '[data-sact="toggle"]', '.bclock']) {
      const el = q(sel); el.classList.remove('swap'); void el.offsetWidth; el.classList.add('swap');
    }
  }
  pageState = here;
}
function drawMini() {
  const root = banner(), q = (x) => root.querySelector(x);
  const left = target() - elapsed();
  const [icon, word] = s.running ? ['pause', 'Pause'] : elapsed() > 0 ? ['play', 'Resume'] : ['play', 'Start'];
  q('.bar').classList.toggle('running', s.running);
  q('.bar').classList.toggle('over', left < 0);
  q('.bclock').textContent = timeText();
  const t = q('[data-sact="toggle"]');
  t.innerHTML = ICON[icon]; t.setAttribute('aria-label', `${word} timer`); t.classList.toggle('pausing', s.running);
}
function tick() {
  if (!s) return;
  draw();
  if (s.running && !s.fired && target() - elapsed() <= 0) {
    s.fired = true; save(); draw();
    (hereNow() ? pageSlot : banner()).querySelector('.live').textContent = "Time's up.";
    toast("Time's up. Keep going, or tap Finish.");
    navigator.vibrate?.([200, 100, 200]); // a gentle buzz; needs no permission
    chime();
  }
}
function clear() {
  s = null; menuOpen = false;
  setTicking(false); keepAwake(false); save(); render();
  listeners.forEach((f) => f(s));
}

// ---------- Actions ----------
// Starts a session. Call this straight from a tap, so the browser allows sound later.
export function startSession(ex, tier) {
  if (s) return false;
  ensureAudio();
  s = { id: ex.id, title: ex.title, tier, minutes: ex.time_tiers[tier].minutes, base: 0, since: Date.now(), running: true, fired: false };
  menuOpen = false;
  save(); render(); setTicking(true); keepAwake(true);
  listeners.forEach((f) => f(s));
  return true;
}
function toggle() {
  if (s.running) { s.base = elapsed(); s.running = false; setTicking(false); keepAwake(false); }
  else { ensureAudio(); s.since = Date.now(); s.running = true; setTicking(true); keepAwake(true); }
  save(); draw();
}
function reset() { s.running = false; s.base = 0; s.fired = false; setTicking(false); keepAwake(false); save(); draw(); }
async function stop() { // asks first, so a stray tap cannot throw your session away
  const yes = await confirmDialog({ title: 'Discard this exercise?', message: 'Your timer will be cleared and nothing will be logged.',
    confirmText: 'Discard', cancelText: 'Keep going', danger: true });
  if (yes && s) clear();
}
// Finish: minutes spent = timer time (if over 30 seconds), otherwise the planned length. The log lets you change it.
function finish() {
  const mins = elapsed() >= 30000 ? Math.max(1, Math.round(elapsed() / 60000)) : s.minutes;
  const { id, tier } = s;
  location.hash = `#/log/${encodeURIComponent(id)}/${encodeURIComponent(tier)}/${mins}`; // set first, so the screen goes straight to the log
  clear();
}
function onBarClick(e) {
  const b = e.target.closest('[data-sact]');
  if (!b) return;
  const act = b.dataset.sact;
  if (act === 'menu') { menuOpen = !menuOpen; draw(); return; }
  if (act === 'lognotime') { menuOpen = false; draw(); pageInfo?.onLog?.(); return; }
  if (act === 'main' && !s) { pageInfo?.onStart?.(); return; }
  if (!s) return;
  switch (act) {
    case 'toggle': toggle(); break;
    case 'main': if (hereNow()) finish(); break;
    case 'open': location.hash = `#/exercise/${encodeURIComponent(s.id)}/${encodeURIComponent(s.tier)}`; break;
    case 'reset': menuOpen = false; reset(); break;
    case 'mute': sound = !sound; setSetting('timer_sound', sound); menuOpen = false; draw(); break;
    case 'stop': menuOpen = false; draw(); stop(); break;
  }
}

// ---------- The exercise page uses these ----------
// info: { id, title, minutes, onStart(), onLog() }. The header shows the planned length until you start.
export function attachPageBar(slot, info) {
  detachPageBar();
  pageSlot = slot; pageInfo = { ...info }; pageState = undefined; menuOpen = false;
  slot.innerHTML = pageHtml(info.title); slot.onclick = onBarClick;
  render();
}
export function setPageInfo(patch) { if (pageInfo) { Object.assign(pageInfo, patch); draw(); } }
export function detachPageBar() {
  if (!pageSlot) return;
  pageSlot.innerHTML = ''; pageSlot.onclick = null; pageSlot.className = '';
  pageSlot = null; pageInfo = null; menuOpen = false;
  render(); // back to the slim bar, if a session is still running
}

export async function initSession() {
  sound = (await getSetting('timer_sound')) !== false;
  const saved = await getSetting('active_session');
  if (saved && saved.id && typeof saved.title === 'string' && Number.isFinite(saved.minutes) && Number.isFinite(saved.base)) {
    s = saved;
    if (target() - elapsed() <= 0) s.fired = true; // do not chime for time that passed while the app was closed
    render();
    if (s.running) { setTicking(true); keepAwake(true); }
  }
  banner().onclick = onBarClick;
  addEventListener('pointerdown', () => { if (s) ensureAudio(); }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (s?.running && document.visibilityState === 'visible') { wake = null; keepAwake(true); } // the phone releases it when you leave
  });
  // Tapping elsewhere, or pressing Escape, closes the "..." menu.
  document.addEventListener('click', (e) => { if (menuOpen && !e.target.closest('.phead')) { menuOpen = false; draw(); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menuOpen) { menuOpen = false; draw(); } });
}
