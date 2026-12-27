/* Landing: portada estática. CTA a host y entrada como mando con el codigo de la sala (o su enlace). */

import { normalizeRoomCode, isValidRoomCode } from './net/room.js';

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

/* ---------- entrada como mando con codigo o enlace ---------- */
const joinForm = $('#join-form');
const roomInput = $('#room');
const nameInput = $('#name');
const errEl = $('#join-err');

function showError(msg) {
  if (!errEl) return;
  errEl.textContent = msg;
  errEl.hidden = false;
}

/**
 * Acepta el codigo de la sala ("K7QM2H", "K7Q-M2H") o un enlace del host (controller.html#r=K7QM2H).
 * Devuelve { code } o { error }.
 */
function extractRoom(raw) {
  const text = (raw || '').trim();
  if (!text) return { error: 'Escribí el código de la sala que muestra la pantalla.' };

  if (/^https?:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      const hp = new URLSearchParams((url.hash || '').replace(/^#/, ''));
      const code = normalizeRoomCode(hp.get('r') || '');
      if (!isValidRoomCode(code)) return { error: 'Ese enlace no trae un código de sala válido.' };
      return { code };
    } catch {
      return { error: 'El enlace no es válido.' };
    }
  }

  const code = normalizeRoomCode(text);
  if (!isValidRoomCode(code)) return { error: 'El código de sala tiene 6 letras o números. Revisá lo que muestra la pantalla.' };
  return { code };
}

joinForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  if (errEl) errEl.hidden = true;

  const { code, error } = extractRoom(roomInput?.value);
  if (error) { showError(error); roomInput?.focus(); return; }

  const name = (nameInput?.value || '').trim().slice(0, 14);
  if (!name) { showError('Escribí tu nombre.'); nameInput?.focus(); return; }

  const url = new URL('controller.html', location.href);
  url.searchParams.set('name', name);
  url.hash = 'r=' + code;
  location.href = url.toString();
});
