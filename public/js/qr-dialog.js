// Link mit „Kopieren“ und „QR-Code“. Der Code entsteht im Browser aus genau dem Link, der daneben steht.
import { T } from './i18n.js';
import { h, modal, toast } from './util.js';
import { qrSvg } from './qr.js';

export function openQr(url, title) {
  const svg = qrSvg(url, T`QR-Code: ${url}`);
  if (!svg) return toast(T('Dieser Link ist zu lang für einen QR-Code.'));
  modal(title, h('div', { class: 'form' }, h('div', { class: 'qr-box', id: 'qr-code', 'data-url': url, html: svg }),
    h('p', { class: 'muted small', style: { overflowWrap: 'anywhere' } }, url),
    h('p', { class: 'muted small' }, T('Der Code enthält nur den Link. Wer ihn scannt, hat dieselben Rechte wie mit dem Link selbst.')),
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => {
      const a = h('a', { href: URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })), download: 'qr-code.svg' });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    } }, T('Als SVG herunterladen')))));
}

export const qrButton = (url, title) => h('button', { type: 'button', class: 'btn', 'data-qr': '', onclick: () => openQr(url, title) }, T('QR-Code'));

export function linkField(url, title) {
  const field = h('input', { type: 'text', value: url, readonly: true, 'aria-label': title, onclick: (e) => e.target.select() });
  return h('div', { class: 'copy-row' }, field, h('button', { type: 'button', class: 'btn', onclick: async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      field.select();
      document.execCommand('copy');
    }
    toast(T('Link kopiert'));
  } }, T('Kopieren')), qrButton(url, title));
}
