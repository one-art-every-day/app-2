// suggest.js: picks 3 suggestions and explains each one. Plain rules, no AI.
// Three time choices. Each allows exercises whose time tier falls inside its range (in minutes).
export const TIME_OPTIONS = [20, 60, 90];
export const TIME_LABEL = { 20: '5–20', 60: '30–60', 90: '90+' };
const RANGE = { 20: [5, 20], 60: [21, 60], 90: [45, Infinity] };
export const KIT_ORDER = ['basic', 'plus', 'full']; // each level includes the ones before it
export const kitOf = (ex) => ex.kit || (ex.travel_friendly ? 'basic' : 'full');
const TIERS = ['quick', 'short', 'session', 'deep'];

// The longest tier this exercise has inside the chosen range (or null if none fits).
export function tierFor(ex, time) {
  const [lo, hi] = RANGE[time];
  const fit = TIERS.filter((t) => ex.time_tiers[t] && ex.time_tiers[t].minutes >= lo && ex.time_tiers[t].minutes <= hi);
  return fit.length ? fit[fit.length - 1] : null;
}

const daysAgo = (dateStr, now) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Math.floor((now - new Date(y, m - 1, d)) / 86400000);
};
export const ago = (days) => days < 14 ? `${days} day${days === 1 ? '' : 's'}`
  : days < 60 ? `${Math.round(days / 7)} weeks` : `${Math.round(days / 30)} months`;
const shuffle = (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((x) => x[1]);

// sessions need: date ("2026-12-05"), exercise_id, medium, principles[], satisfaction (1-5), flags[].
export function suggest({ exercises, sessions, names, time, kit, exclude = [], omit = [], now = new Date() }) {
  const pool = exercises
    .filter((e) => e.status === 'active' && !omit.includes(e.id) && KIT_ORDER.indexOf(kitOf(e)) <= KIT_ORDER.indexOf(kit))
    .map((ex) => ({ ex, tier: tierFor(ex, time) })).filter((c) => c.tier);
  if (!pool.length) return [];

  // What does the history say? Days since each principle and each exercise were last practiced.
  const lastP = {}, byEx = {};
  for (const s of sessions) {
    const d = daysAgo(s.date, now);
    for (const p of s.principles || []) lastP[p] = Math.min(lastP[p] ?? Infinity, d);
    if (!s.exercise_id) continue;
    const r = (byEx[s.exercise_id] ||= { n: 0, sum: 0, rated: 0, last: Infinity, redo: false });
    r.n++; r.last = Math.min(r.last, d);
    if (s.satisfaction) { r.sum += s.satisfaction; r.rated++; }
    if ((s.flags || []).includes('redo')) r.redo = true;
  }
  const lastMedium = [...sessions].sort((a, b) => (a.date < b.date ? 1 : -1))[0]?.medium;
  const neglect = (p) => Math.min(lastP[p] ?? 60, 60); // 60 = never, or long ago

  // Score = neglect bonus + variety bonus - repetition penalty.
  const scored = pool.map((c) => {
    const r = byEx[c.ex.id];
    const bonus = c.ex.principles.reduce((t, p) => t + p.weight * neglect(p.id), 0) / 60;
    let variety = Math.min(r ? r.last : 30, 30) / 30;
    if (lastMedium && !c.ex.media.includes('any') && !c.ex.media.includes(lastMedium)) variety += 0.3;
    let penalty = 0;
    if (r && r.last < 3) penalty += 1;
    if (r && r.rated && r.sum / r.rated <= 2 && !r.redo) penalty += 0.5;
    return { ...c, r, total: bonus + variety - penalty };
  });

  const used = new Set();
  // Takes a random pick from the top few of a list, skipping used ones and (if possible) shuffled-away ones.
  const take = (list, top = 3) => {
    const fresh = list.filter((c) => !used.has(c.ex.id));
    const novel = fresh.filter((c) => !exclude.includes(c.ex.id));
    const from = novel.length ? novel : fresh;
    if (!from.length) return null;
    const c = from[Math.floor(Math.random() * Math.min(top, from.length))];
    used.add(c.ex.id);
    return c;
  };
  const result = (c, role, reason) => ({ exercise: c.ex, tier: c.tier, minutes: c.ex.time_tiers[c.tier].minutes, role, reason });
  const serious = scored.filter((c) => c.ex.type !== 'play');
  const out = [];
  // Short phrase naming what an exercise trains, e.g. "value and composition and design".
  const works = (ex) => ex.principles.slice(0, 2).map((p) => names[p.id] || p.id).join(', ');

  // The one-line reasons, shared by the normal picks and by Shuffle.
  const gapReason = (c) => {
    if (!sessions.length) return `Random pick: trains ${works(c.ex)}`;
    const p = c.ex.principles.reduce((best, x) => (x.weight * neglect(x.id) > best.weight * neglect(best.id) ? x : best));
    const d = lastP[p.id], n = names[p.id] || p.id;
    return d === undefined ? `Haven't practiced ${n} yet`
      : d >= 14 ? `Haven't practiced ${n} in ${ago(d)}` : `Keeps ${n} fresh (${ago(d)} ago)`;
  };
  const famReason = (c) => (c.r
    ? `Done ${c.r.n}x${c.r.rated ? `, rated ${(c.r.sum / c.r.rated).toFixed(1)} of 5` : ''}`
    : `Gentle start: trains ${works(c.ex)}`);

  // Shuffle: three fresh picks, whatever their role. Anything not shown last time comes first,
  // so as much as possible changes (how much depends on how many exercises fit your time and supplies).
  if (exclude.length) {
    const chosen = [...shuffle(scored.filter((c) => !exclude.includes(c.ex.id))), ...shuffle(scored.filter((c) => exclude.includes(c.ex.id)))].slice(0, 3);
    chosen.sort((a, b) => (a.ex.type === 'play') - (b.ex.type === 'play') || b.total - a.total); // strongest first, play last
    return chosen.map((c, i) => (c.ex.type === 'play' ? result(c, 'play', c.ex.hook || 'Just for fun')
      : i === 0 ? result(c, 'gap', gapReason(c))
      : c.r ? result(c, 'familiar', famReason(c)) : result(c, 'other', `Another option: trains ${works(c.ex)}`)));
  }

  // 1. Fills a gap: the exercise that targets what you have practiced least.
  const gap = take(sessions.length ? [...serious].sort((a, b) => b.total - a.total) : shuffle(serious));
  if (gap) out.push(result(gap, 'gap', gapReason(gap)));

  // 2. Familiar favorite: something you have done and liked, or an easy one if you are new.
  const fam = (c) => (c.r ? (c.r.rated ? c.r.sum / c.r.rated : 3) + Math.min(c.r.n, 5) * 0.2 - (c.r.last < 3 ? 1 : 0)
    : -c.ex.difficulty + Math.random() * 0.5);
  const comfy = take([...serious].sort((a, b) => fam(b) - fam(a)), 2);
  if (comfy) out.push(result(comfy, 'familiar', famReason(comfy)));

  // 3. Play: no goal, no judging. If no play exercise fits, offer something different instead.
  const play = take(shuffle(scored.filter((c) => c.ex.type === 'play')), 1);
  if (play) out.push(result(play, 'play', play.ex.hook || 'Just for fun'));
  else { const any = take(shuffle(scored), 1); if (any) out.push(result(any, 'play', any.ex.hook || 'Something different')); }
  return out;
}
