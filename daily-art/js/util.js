// Small helpers shared by every screen.

// Makes user-typed text safe to place inside HTML (blocks injected code).
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Only allow web links that start with https:// (blocks "javascript:" tricks).
export const safeLink = (u) => (/^https:\/\//i.test(u) ? u : '');

export const uid = () => (crypto.randomUUID ? crypto.randomUUID()
  : Date.now().toString(36) + Math.random().toString(36).slice(2));

// "2026-12-05" style date key in the phone's local time.
export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// First day of the week containing date d. startsOn: 0 = Sunday (our default), 1 = Monday.
export function weekStart(d = new Date(), startsOn = 0) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() - startsOn + 7) % 7));
  return x;
}

// Shows a short message at the bottom of the screen, then removes it.
export function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3000);
}

// Shrinks a photo to about 800 px on its long edge and returns a JPEG data URL.
// Redrawing it on a canvas also drops hidden details such as GPS location.
export async function shrinkImage(file, max = 800) {
  if (!file.type.startsWith('image/') || file.size > 30e6) throw new Error('Please choose a photo under 30 MB.');
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c.toDataURL('image/jpeg', 0.8);
}

// Only lets a saved photo through if it really is an image data URL (protects against tampered backups).
export const safeImage = (p) => (typeof p === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p) ? p : '');

// A confirmation box in the middle of the screen. Resolves to true (confirmed) or false (cancelled).
// Cancel has the focus to begin with, so a stray tap or Enter will not confirm by accident.
export function confirmDialog({ title, message, confirmText = 'Confirm', cancelText = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    const previous = document.activeElement;
    const wrap = document.createElement('div');
    wrap.className = 'modal';
    wrap.innerHTML = `<div class="sheet" role="alertdialog" aria-modal="true" aria-labelledby="m-t" aria-describedby="m-d">
      <h2 id="m-t"></h2><p id="m-d"></p>
      <div class="actions"><button class="btn secondary" data-m="no"></button><button class="btn${danger ? ' danger' : ''}" data-m="yes"></button></div></div>`;
    wrap.querySelector('#m-t').textContent = title;
    wrap.querySelector('#m-d').textContent = message;
    wrap.querySelector('[data-m="no"]').textContent = cancelText;
    wrap.querySelector('[data-m="yes"]').textContent = confirmText;
    const buttons = [...wrap.querySelectorAll('button')];
    const finish = (v) => { document.removeEventListener('keydown', onKey); wrap.remove(); previous?.focus?.(); resolve(v); };
    const onKey = (e) => {
      if (e.key === 'Escape') finish(false);
      else if (e.key === 'Tab') { e.preventDefault(); buttons[(buttons.indexOf(document.activeElement) + 1) % 2].focus(); } // keep focus inside the box
    };
    wrap.onclick = (e) => {
      const b = e.target.closest('[data-m]');
      if (b) finish(b.dataset.m === 'yes'); else if (e.target === wrap) finish(false);
    };
    document.addEventListener('keydown', onKey);
    document.body.appendChild(wrap);
    buttons[0].focus();
  });
}
