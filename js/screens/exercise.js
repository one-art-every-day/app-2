// exercise.js: the Exercise screen. The title and timer controls are one sticky header (see session.js),
// and it keeps the same shape before and after you start. Below it: length, tip, reference and steps.
import { get } from '../db.js';
import { esc } from '../util.js';
import { getSession, onSessionChange, startSession, attachPageBar, setPageInfo, detachPageBar } from '../session.js';

const TIERS = ['quick', 'short', 'session', 'deep'];
const REF = { life: 'Work from life', photo: 'Work from a photo', imagination: 'Work from imagination', master: 'Copy a master work' };

// Returns a cleanup function, which the router calls when you leave this screen.
export async function renderExercise(root, id, tierParam) {
  const ex = await get('exercises', id);
  if (!ex) {
    root.innerHTML = '<div class="card"><p>That exercise was not found.</p><p class="muted"><a href="#/today">Back to Today</a></p></div>';
    return;
  }
  const have = TIERS.filter((t) => ex.time_tiers[t]);
  let tier = have.includes(tierParam) ? tierParam : have[0];

  root.innerHTML = `
    <div id="timerslot"></div>
    <p class="muted">${esc(ex.description)}</p>
    ${have.length > 1 ? `<div class="chips tiers" role="radiogroup" aria-label="How long">${have.map((t) =>
      `<button class="chip" role="radio" aria-checked="false" data-tier="${t}">${ex.time_tiers[t].minutes} min</button>`).join('')}</div>` : ''}
    <p id="variation" class="note"></p>
    <div id="busy"></div>
    <div class="card">
      <p class="role">Find a reference</p>
      <p>${esc(ex.subject_prompt)}</p>
      <p class="muted">${esc(REF[ex.reference_mode] || 'Choose your reference')}. You'll need: ${esc(ex.materials_needed.join(', '))}</p>
    </div>
    <h2>Steps</h2>
    <ol class="steps">${ex.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>`;
  const $ = (q) => root.querySelector(q);
  const mins = () => ex.time_tiers[tier].minutes;

  // The header is always here. Only its contents change (Start becomes Finish, and so on), so nothing below it moves.
  attachPageBar($('#timerslot'), { id: ex.id, title: ex.title, minutes: mins(),
    onStart: () => startSession(ex, tier),
    onLog: () => { location.hash = `#/log/${encodeURIComponent(id)}/${tier}/${mins()}`; } });

  function update() {
    const s = getSession(), here = s && s.id === id;
    if (here) tier = s.tier;
    $('#variation').textContent = ex.time_tiers[tier]?.instruction || '';
    // The length buttons stay in place but lock once you start, with your choice still highlighted.
    root.querySelectorAll('[data-tier]').forEach((b) => { b.setAttribute('aria-checked', String(b.dataset.tier === tier)); b.disabled = !!here; });
    $('#busy').innerHTML = s && !here ? `<div class="card"><p>You already have an exercise in progress.</p>
      <p class="muted"><a href="#/exercise/${encodeURIComponent(s.id)}/${encodeURIComponent(s.tier)}">Go back to ${esc(s.title)}</a></p></div>` : '';
    setPageInfo({ minutes: mins() });
  }
  root.onclick = (e) => {
    const b = e.target.closest('button');
    if (b?.dataset.tier && !getSession()) { tier = b.dataset.tier; update(); }
  };
  update();
  const stopListening = onSessionChange(update);
  return () => { stopListening(); detachPageBar(); }; // the router calls this when you leave
}
