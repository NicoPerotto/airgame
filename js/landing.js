/* Landing: portada estática sin servidor. CTA a host y pegado de enlace/oferta para entrar como mando. */

const $ = (s) => document.querySelector(s);
const $$ = (s, ctx = document) => [...ctx.querySelectorAll(s)];

/* ---------- nav: sólido al hacer scroll ---------- */
const nav = $('#nav');
const onScroll = () => nav?.classList.toggle('solid', window.scrollY > 24);
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

/* ---------- slides de la TV ---------- */
const slides = $$('.tv .slide');
const tag = $('#tag');
const SLIDE_NAMES = { pong: 'Pong', bomberman: 'Bomber Arena', tanks: 'Duelo de Tanques' };
let slideIdx = 0;
setInterval(() => {
  slides[slideIdx]?.classList.remove('on');
  slideIdx = (slideIdx + 1) % slides.length;
  slides[slideIdx]?.classList.add('on');
  if (tag) tag.textContent = SLIDE_NAMES[slides[slideIdx]?.dataset.game] || '';
}, 5000);

/* ---------- entrada como mando con enlace u oferta pegada ---------- */
const joinForm = $('#join-form');
const offerInput = $('#offer');
const nameInput = $('#name');
const errEl = $('#join-err');

function showError(msg) {
  if (!errEl) return;
  errEl.textContent = msg;
  errEl.hidden = false;
}

/**
 * Acepta el enlace completo del host (controller.html#o=m1....) o la oferta cruda.
 * Devuelve { payload, name } o { error }.
 */
function extractOffer(raw) {
  const text = (raw || '').trim();
  if (!text) return { error: 'Pegá el enlace o la oferta que te dio la pantalla.' };

  if (/^https?:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      const hp = new URLSearchParams((url.hash || '').replace(/^#/, ''));
      const payload = hp.get('o');
      if (!payload) return { error: 'Ese enlace no trae una oferta del host (falta #o=...).' };
      return { payload, name: url.searchParams.get('name') || '' };
    } catch {
      return { error: 'El enlace no es válido.' };
    }
  }

  const payload = text.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9_.-]+$/.test(payload)) {
    return { error: 'La oferta tiene caracteres que no corresponden. Copiala de nuevo desde la pantalla.' };
  }
  return { payload, name: '' };
}

joinForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  if (errEl) errEl.hidden = true;

  const { payload, name: urlName, error } = extractOffer(offerInput?.value);
  if (error) { showError(error); offerInput?.focus(); return; }

  const name = ((nameInput?.value || '').trim() || urlName || '').slice(0, 14);
  if (!name) { showError('Escribí tu nombre.'); nameInput?.focus(); return; }

  const url = new URL('controller.html', location.href);
  url.searchParams.set('pid', 'ctl_' + Math.random().toString(36).slice(2, 10));
  url.searchParams.set('name', name);
  url.hash = 'o=' + payload;
  location.href = url.toString();
});
