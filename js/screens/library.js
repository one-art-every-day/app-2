// library.js: browse, search, filter, add, edit and retire exercises. Reached from Settings.
import { get, getAll, getSetting, put, cleanExercise } from '../db.js';
import { esc, uid, toast } from '../util.js';
import { kitOf } from '../suggest.js';

const KITS = { basic: 'Basic', plus: 'Basic+', full: 'Full' };
const TIERS = ['quick', 'short', 'session', 'deep'];
const TIER_LABEL = { quick: 'Quick (about 5 to 10 min)', short: 'Short (15 to 30 min)', session: 'Session (45 to 90 min)', deep: 'Deep (2 hr or more)' };
const TYPES = { value_study: 'Value study', value_color_study: 'Value and color study', technique_study: 'Technique study',
  master_copy: 'Master copy', drawing_from_life: 'Drawing from life', composition: 'Composition and design',
  play: 'Play (used for the playful pick)' };
const REFS = [['life', 'Life'], ['photo', 'Photo'], ['imagination', 'Imagination'], ['master', 'Master work']];
const list = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);

// ---------- The list ----------
export async function renderLibrary(root) {
  const [all, principles] = await Promise.all([getAll('exercises'), getSetting('principles')]);
  all.sort((a, b) => a.title.localeCompare(b.title));
  const st = { q: '', status: 'active', travel: false, principle: '' };
  const tag = (g, v, label, role) => `<button class="tag" role="${role}" aria-checked="false" data-g="${g}" data-v="${v}">${label}</button>`;
  root.innerHTML = `
    <p><a href="#/settings">Back to Settings</a></p>
    <h1>Exercise library</h1>
    <a class="btn" href="#/libedit/new">Add exercise</a>
    <label for="q">Search</label>
    <input id="q" type="search" placeholder="Title, tag or subject" autocomplete="off">
    <label for="fp">Principle</label>
    <select id="fp"><option value="">All principles</option>${(principles || []).map((p) => `<option value="${esc(p.id)}">${esc(p.label)}</option>`).join('')}</select>
    <div class="tags spaced" role="radiogroup" aria-label="Show">${tag('status', 'active', 'Active', 'radio')}${tag('status', 'retired', 'Retired', 'radio')}${tag('status', 'all', 'All', 'radio')}</div>
    <div class="tags spaced">${tag('travel', 'x', 'Basic supplies only', 'checkbox')}</div>
    <p id="count" class="muted"></p>
    <div id="list"></div>`;
  const $ = (s) => root.querySelector(s);

  function draw() {
    const q = st.q.trim().toLowerCase();
    const hit = all.filter((e) => (st.status === 'all' || e.status === st.status) && (!st.travel || kitOf(e) === 'basic')
      && (!st.principle || e.principles.some((p) => p.id === st.principle))
      && (!q || [e.title, e.description, ...e.tags, ...e.subjects, ...e.media].join(' ').toLowerCase().includes(q)));
    root.querySelectorAll('[data-g]').forEach((b) => b.setAttribute('aria-checked',
      String(b.dataset.g === 'status' ? st.status === b.dataset.v : st.travel)));
    $('#count').textContent = `${hit.length} exercise${hit.length === 1 ? '' : 's'}`;
    $('#list').innerHTML = hit.map((e) => {
      const mins = TIERS.filter((t) => e.time_tiers[t]).map((t) => e.time_tiers[t].minutes).join(', ');
      return `<a class="item" href="#/libedit/${encodeURIComponent(e.id)}"><span class="txt">
        <strong>${esc(e.title)}${e.status === 'retired' ? ' <span class="badge">Retired</span>' : ''} <span class="badge">${KITS[kitOf(e)]}</span></strong>
        <span class="muted">${esc(mins)} min, ${esc(e.media.includes('any') ? 'any medium' : e.media.join(' or '))}</span></span></a>`;
    }).join('') || '<div class="card"><p>Nothing matches.</p><p class="muted">Try clearing a filter.</p></div>';
  }
  root.oninput = (e) => {
    if (e.target.id === 'q') st.q = e.target.value;
    else if (e.target.id === 'fp') st.principle = e.target.value;
    else return;
    draw();
  };
  root.onclick = (e) => {
    const b = e.target.closest('[data-g]');
    if (!b) return;
    if (b.dataset.g === 'status') st.status = b.dataset.v; else st.travel = !st.travel;
    draw();
  };
  draw();
}

// ---------- Add or edit one exercise ----------
export async function renderLibEdit(root, id) {
  const ex = id && id !== 'new' ? await get('exercises', id) : null;
  if (id && id !== 'new' && !ex) {
    root.innerHTML = '<p><a href="#/library">Back to library</a></p><div class="card"><p>That exercise was not found.</p></div>';
    return;
  }
  const principles = (await getSetting('principles')) || [];
  const f = { ref: ex?.reference_mode || 'photo', diff: ex?.difficulty || 1, kit: ex ? kitOf(ex) : 'basic',
    prin: new Map((ex?.principles || []).map((p) => [p.id, p.weight])) };
  const types = { ...TYPES }; if (ex?.type && !types[ex.type]) types[ex.type] = ex.type;
  const tag = (g, v, label, role) => `<button class="tag" role="${role}" aria-checked="false" data-g="${g}" data-v="${esc(v)}">${esc(label)}</button>`;
  const val = (v) => esc(v ?? '');

  root.innerHTML = `
    <p><a href="#/library">Back to library</a></p>
    <h1>${ex ? 'Edit exercise' : 'New exercise'}</h1>
    ${ex ? `<p><a href="#/exercise/${encodeURIComponent(ex.id)}/${TIERS.find((t) => ex.time_tiers[t])}">Open its exercise page</a></p>` : ''}
    <label for="title">Title</label><input id="title" type="text" maxlength="120" value="${val(ex?.title)}">
    <label for="desc">Short description</label><input id="desc" type="text" maxlength="400" value="${val(ex?.description)}">
    <label for="steps">Steps (one per line, keep each short)</label>
    <textarea id="steps" rows="6">${val((ex?.steps || []).join('\n'))}</textarea>
    <label for="prompt">Suggested subject to find a reference for</label>
    <input id="prompt" type="text" maxlength="400" value="${val(ex?.subject_prompt)}">
    <label for="type">Type</label>
    <select id="type">${Object.entries(types).map(([k, l]) => `<option value="${esc(k)}"${(ex?.type || 'technique_study') === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>
    <p class="sub">Reference</p>
    <div class="tags" role="radiogroup" aria-label="Reference">${REFS.map(([v, l]) => tag('ref', v, l, 'radio')).join('')}</div>
    <p class="sub">Principles</p>
    <div class="tags">${principles.map((p) => tag('prin', p.id, p.label, 'checkbox')).join('')}</div>
    <p class="sub">Difficulty</p>
    <div class="tags" role="radiogroup" aria-label="Difficulty">${[[1, '1 Easy'], [2, '2 Medium'], [3, '3 Hard']].map(([v, l]) => tag('diff', v, l, 'radio')).join('')}</div>
    <label for="media">Media (separate with commas, or leave empty for any)</label><input id="media" type="text" value="${val((ex?.media || []).filter((m) => m !== 'any').join(', '))}">
    <label for="materials">Materials needed (commas)</label><input id="materials" type="text" value="${val((ex?.materials_needed || []).join(', '))}">
    <label for="subjects">Subjects (commas)</label><input id="subjects" type="text" value="${val((ex?.subjects || []).join(', '))}">
    <label for="tags">Tags (commas)</label><input id="tags" type="text" value="${val((ex?.tags || []).join(', '))}">
    <p class="sub">Supplies needed (at least)</p>
    <div class="tags" role="radiogroup" aria-label="Supplies">${Object.entries(KITS).map(([v, l]) => tag('kit', v, l, 'radio')).join('')}</div>
    <p class="muted">Basic is pen and pencil. Basic+ adds colored pencil, watercolor and digital. Full is everything.</p>
    <h2>Lengths</h2>
    <p class="muted">Fill in the minutes for each length you want. Leave the others empty.</p>
    ${TIERS.map((t) => `<p class="sub">${TIER_LABEL[t]}</p>
      <label for="m-${t}">Minutes</label><input id="m-${t}" type="number" inputmode="numeric" min="1" max="600" value="${val(ex?.time_tiers[t]?.minutes)}">
      <label for="i-${t}">What changes at this length</label><input id="i-${t}" type="text" maxlength="400" value="${val(ex?.time_tiers[t]?.instruction)}">`).join('')}
    <p id="err" class="warn" aria-live="assertive"></p>
    <div class="donebar"><button class="btn" data-act="save">Save exercise</button></div>
    ${ex ? `<button class="linkbtn ${ex.status === 'retired' ? '' : 'danger'}" data-act="retire">${ex.status === 'retired' ? 'Restore this exercise' : 'Retire this exercise'}</button>
      <p class="muted center">${ex.status === 'retired' ? 'Retired exercises are not suggested.' : 'Retiring hides it from suggestions. Your past sessions stay.'}</p>` : ''}`;
  const $ = (s) => root.querySelector(s);
  const paint = () => root.querySelectorAll('[data-g]').forEach((b) => {
    const { g, v } = b.dataset;
    b.setAttribute('aria-checked', String({ ref: f.ref === v, prin: f.prin.has(v), diff: String(f.diff) === v, kit: f.kit === v }[g]));
  });
  const fail = (msg, focus) => { $('#err').textContent = msg; if (focus) $(focus).focus(); };

  async function save() {
    const tiers = {};
    for (const t of TIERS) {
      const m = $(`#m-${t}`).value.trim();
      if (m) tiers[t] = { minutes: Number(m), instruction: $(`#i-${t}`).value.trim() };
    }
    const steps = $('#steps').value.split('\n').map((x) => x.trim()).filter(Boolean);
    if (!$('#title').value.trim()) return fail('Please give it a title.', '#title');
    if (!steps.length) return fail('Please add at least one step.', '#steps');
    if (!f.prin.size) return fail('Please pick at least one principle.');
    if (!Object.keys(tiers).length) return fail('Please fill in minutes for at least one length.', '#m-quick');
    if (Object.values(tiers).some((t) => !(t.minutes >= 1 && t.minutes <= 600))) return fail('Minutes must be between 1 and 600.');
    const media = list($('#media').value);
    let clean;
    try {
      clean = cleanExercise({ id: ex?.id || `custom-${uid().slice(0, 8)}`, title: $('#title').value, description: $('#desc').value, steps,
        type: $('#type').value, subjects: list($('#subjects').value), media: media.length ? media : ['any'], time_tiers: tiers,
        kit: f.kit, materials_needed: list($('#materials').value), reference_mode: f.ref, subject_prompt: $('#prompt').value,
        hook: ex?.hook, principles: [...f.prin].map(([pid, w]) => ({ id: pid, weight: w ?? 1 })), difficulty: Number(f.diff),
        tags: list($('#tags').value), status: ex?.status || 'active' });
    } catch (err) { return fail(err.message); }
    $('[data-act="save"]').disabled = true; // prevents saving twice
    // user_edited protects your changes when the starter pack is updated later.
    await put('exercises', { ...clean, user_edited: true, source: ex?.source || (ex ? undefined : 'custom') });
    toast(ex ? 'Exercise saved' : 'Exercise added');
    location.hash = '#/library';
  }

  root.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const { g, v, act } = b.dataset;
    if (g === 'ref') f.ref = v;
    else if (g === 'diff') f.diff = Number(v);
    else if (g === 'kit') f.kit = v;
    else if (g === 'prin') f.prin.has(v) ? f.prin.delete(v) : f.prin.set(v, ex?.principles.find((p) => p.id === v)?.weight ?? 1);
    else if (act === 'save') return save();
    else if (act === 'retire') {
      await put('exercises', { ...ex, status: ex.status === 'retired' ? 'active' : 'retired', user_edited: true });
      toast(ex.status === 'retired' ? 'Restored' : 'Retired. It will not be suggested.');
      location.hash = '#/library';
      return;
    } else return;
    paint();
  };
  paint();
}
