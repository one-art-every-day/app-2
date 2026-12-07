// log.js: the quick log. Everything is pre-filled from the exercise, so saving takes a few taps.
import { get, getSetting, put } from '../db.js';
import { esc, uid, dayKey, shrinkImage, toast } from '../util.js';
import { afterLog } from './routines.js';

const REFS = [['life', 'Life'], ['photo', 'Photo'], ['imagination', 'Imagination'], ['master', 'Master work']];
const OUTPUTS = [['study', 'Study or sketch'], ['finished', 'Finished piece'], ['experiment', 'Experiment'], ['partial', 'Partial or abandoned']];
const FLAGS = [['favorite', 'Favorite'], ['redo', 'Redo this'], ['sellable', 'Sellable potential']];
const MEDIA = ['pencil', 'pen', 'colored pencil', 'watercolor', 'acrylic', 'oil', 'digital'];

// id is an exercise id, or empty for a freeform session. mins is what the timer measured (or the planned length).
export async function renderLog(root, id, tier, minsParam) {
  const ex = id ? await get('exercises', id) : null;
  const principles = (await getSetting('principles')) || [];
  const planned = ex?.time_tiers[tier]?.minutes;
  const mins = Math.min(Math.max(parseInt(minsParam, 10) || planned || 15, 1), 600);
  const own = ex ? ex.media.filter((m) => m !== 'any') : [];
  // What you have chosen so far. Text boxes are read when you save.
  const f = { rating: 0, medium: own[0] || '', ref: ex?.reference_mode || '', output: 'study', learned: false,
    principles: new Set((ex?.principles || []).map((p) => p.id)), flags: new Set(), photo: '' };

  const tag = (g, v, label, role = 'checkbox') =>
    `<button class="tag" role="${role}" aria-checked="false" data-g="${g}" data-v="${esc(v)}">${esc(label)}</button>`;
  root.innerHTML = `
    <p><a href="#/today" data-act="discard">Discard</a></p>
    <h1>Log session</h1>
    <p class="muted">${esc(ex ? ex.title : 'Freeform session')}</p>

    <h2 id="r-l">How did it go?</h2>
    <div class="chips five" role="radiogroup" aria-labelledby="r-l">
      ${[1, 2, 3, 4, 5].map((n) => `<button class="chip" role="radio" aria-checked="false" data-g="rate" data-v="${n}">${n}</button>`).join('')}
    </div>
    <p class="muted">1 = not happy, 5 = very happy</p>

    <label for="mins">Minutes spent</label>
    <input id="mins" type="number" inputmode="numeric" min="1" max="600" value="${mins}">
    <label for="notes">What I learned</label>
    <textarea id="notes" rows="3" maxlength="1000"></textarea>

    <h2>Photo (optional)</h2>
    <div class="photo">
      <div id="pview"></div>
      <label class="btn secondary filebtn" for="file" id="plabel">Add photo</label>
      <input id="file" type="file" accept="image/*" class="sr">
    </div>
    <p id="pmsg" class="warn" aria-live="polite"></p>

    <h2>Details</h2>
    <p class="sub">Medium</p>
    <div class="tags" role="radiogroup" aria-label="Medium">${[...new Set([...own, ...MEDIA])].map((m) => tag('medium', m, m, 'radio')).join('')}</div>
    <label for="other">Other medium</label>
    <input id="other" type="text" maxlength="60">
    <label for="subject">Subject</label>
    <input id="subject" type="text" maxlength="120" list="subjects" placeholder="e.g. misty hills">
    <datalist id="subjects">${(ex?.subjects || []).filter((x) => x !== 'any').map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
    <p class="sub">Reference</p>
    <div class="tags" role="radiogroup" aria-label="Reference">${REFS.map(([v, l]) => tag('ref', v, l, 'radio')).join('')}</div>
    <p class="sub">Principles worked on</p>
    <div class="tags">${principles.map((p) => tag('prin', p.id, p.label)).join('')}</div>
    <p class="sub">What did you make?</p>
    <div class="tags" role="radiogroup" aria-label="What did you make">${OUTPUTS.map(([v, l]) => tag('out', v, l, 'radio')).join('')}</div>
    <p class="sub">Notes to yourself</p>
    <div class="tags">${tag('learned', 'x', 'Felt like I learned something')}${FLAGS.map(([v, l]) => tag('flag', v, l)).join('')}</div>

    <p id="err" class="warn" aria-live="assertive"></p>
    <div class="donebar"><button class="btn" data-act="save">Save session</button></div>`;
  const $ = (s) => root.querySelector(s);

  const isOn = (g, v) => ({ rate: f.rating === +v, medium: f.medium === v, ref: f.ref === v, out: f.output === v,
    prin: f.principles.has(v), flag: f.flags.has(v), learned: f.learned }[g]);
  const paint = () => root.querySelectorAll('[data-g]').forEach((b) => b.setAttribute('aria-checked', String(isOn(b.dataset.g, b.dataset.v))));
  const flip = (set, v) => (set.has(v) ? set.delete(v) : set.add(v));
  function drawPhoto() {
    $('#pview').innerHTML = f.photo ? `<img src="${f.photo}" alt="Your photo"><button class="linkbtn" data-act="rmphoto">Remove photo</button>` : '';
    $('#plabel').textContent = f.photo ? 'Replace photo' : 'Add photo';
  }

  async function save() {
    const minutes = Math.round(Number($('#mins').value));
    if (!(minutes >= 1 && minutes <= 600)) { $('#err').textContent = 'Please enter minutes between 1 and 600.'; $('#mins').focus(); return; }
    const btn = $('[data-act="save"]'); btn.disabled = true; // prevents saving twice
    try {
      await put('sessions', {
        id: uid(), date: dayKey(), created_at: new Date().toISOString(),
        exercise_id: ex ? ex.id : null, freeform: !ex, time_tier: ex ? tier : null, minutes,
        medium: ($('#other').value.trim() || f.medium).slice(0, 60), subject: $('#subject').value.trim().slice(0, 120),
        reference_mode: f.ref, principles: [...f.principles], output_type: f.output,
        satisfaction: f.rating || null, felt_learned: f.learned, flags: [...f.flags],
        notes: $('#notes').value.trim().slice(0, 1000), photo: f.photo || null,
      });
      const next = await afterLog(ex?.id); // moves a running routine on to its next step
      toast(next.msg || 'Session saved. Nice work!');
      location.hash = next.hash || '#/today';
    } catch (err) {
      btn.disabled = false; $('#err').textContent = `Could not save: ${err.message}`;
    }
  }

  root.onclick = (e) => {
    const b = e.target.closest('button, a[data-act]');
    if (!b) return;
    const { g, v, act } = b.dataset;
    if (g === 'rate') f.rating = f.rating === +v ? 0 : +v;
    else if (g === 'medium') f.medium = f.medium === v ? '' : v;
    else if (g === 'ref') f.ref = f.ref === v ? '' : v;
    else if (g === 'out') f.output = v;
    else if (g === 'prin') flip(f.principles, v);
    else if (g === 'flag') flip(f.flags, v);
    else if (g === 'learned') f.learned = !f.learned;
    else if (act === 'save') return save();
    else if (act === 'rmphoto') { f.photo = ''; drawPhoto(); return; }
    else if (act === 'discard') { if (!confirm('Discard this log without saving?')) e.preventDefault(); return; }
    else return;
    paint();
  };
  root.onchange = async (e) => {
    if (e.target.id !== 'file' || !e.target.files[0]) return;
    $('#pmsg').textContent = '';
    try { f.photo = await shrinkImage(e.target.files[0]); drawPhoto(); }
    catch (err) { $('#pmsg').textContent = err.name === 'InvalidStateError' || err.name === 'EncodingError'
      ? 'That photo could not be read. Try a JPEG or PNG.' : err.message; }
    e.target.value = '';
  };
  paint(); drawPhoto();
}
