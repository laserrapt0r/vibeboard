// Administration: Logo, Kopfzeile, Willkommenstext und Hilfe-Adresse
import { T } from './i18n.js';
import { h, readableOn } from './util.js';

const MAX_W = 512, MAX_H = 160, MAX_CHARS = 390000; // knapp unter der Grenze des Servers

// Verkleinert ein gewähltes Bild. Auch eine SVG-Datei wird dabei zu Bildpunkten: Auf den Server gelangt nie eine.
async function readLogo(file) {
  if (file.size > 10 * 1024 * 1024) throw new Error(T('Die Datei ist zu groß (höchstens 10 MB).'));
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw new Error(T('Die Datei ist kein lesbares Bild.'));
    });
    const w = img.naturalWidth || MAX_W, height = img.naturalHeight || MAX_H;
    const k = Math.min(1, MAX_W / w, MAX_H / height);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k));
    c.height = Math.max(1, Math.round(height * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const png = c.toDataURL('image/png');
    if (png.length <= MAX_CHARS) return png;
    // Safari schreibt kein WebP und liefert dann wieder PNG: So lange verkleinern, bis es passt
    let out = c.toDataURL('image/webp', 0.85);
    for (let f = 0.8; out.length > MAX_CHARS && f > 0.2; f *= 0.8) {
      const s = document.createElement('canvas');
      s.width = Math.max(1, Math.round(c.width * f));
      s.height = Math.max(1, Math.round(c.height * f));
      s.getContext('2d').drawImage(c, 0, 0, s.width, s.height);
      out = s.toDataURL('image/png');
    }
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Liefert { node, values() }; values() enthält die Eingaben für den Bereich „branding“ */
export function brandingFields(b, onError) {
  let logo = b.logo;
  const preview = h('div', { class: 'brand-preview' });
  const color = h('input', { type: 'text', value: b.headerColor, placeholder: '#1f3a5f', spellcheck: 'false', maxlength: 7, id: 'brand-header' });
  const picker = h('input', { type: 'color', value: b.headerColor || '#ffffff', 'aria-label': T('Farbe der Kopfzeile wählen') });
  const remove = h('button', { type: 'button', class: 'btn small', onclick: () => {
    logo = '';
    file.value = '';
    draw();
  } }, T('Logo entfernen'));
  const draw = () => {
    const c = /^#[0-9a-f]{6}$/i.test(color.value) ? color.value : '';
    preview.style.background = c;
    preview.style.color = c ? readableOn(c) : '';
    preview.replaceChildren(logo ? h('img', { class: 'brand-logo', src: logo, alt: T('Logo') }) : h('b', {}, 'vibeboard'), h('span', {}, T('Vorschau der Kopfzeile')));
    remove.classList.toggle('hidden', !logo);
  };
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml', id: 'brand-logo-file', onchange: async () => {
    if (!file.files[0]) return;
    try {
      logo = await readLogo(file.files[0]);
      draw();
    } catch (e) {
      onError(e.message);
    }
  } });
  picker.addEventListener('input', () => {
    color.value = picker.value;
    draw();
  });
  color.addEventListener('input', draw);
  const banner = h('textarea', { rows: 4, maxlength: 1000, id: 'brand-banner' }, b.banner);
  const helpUrl = h('input', { type: 'url', maxlength: 500, value: b.helpUrl, placeholder: 'https://hilfe.example.org', id: 'brand-help' });
  const helpLabel = h('input', { type: 'text', maxlength: 40, value: b.helpLabel, placeholder: T('Hilfe der Organisation') });
  draw();
  return {
    node: h('fieldset', {}, h('legend', {}, T('Eigenes Erscheinungsbild')),
      preview,
      h('label', {}, T('Logo'), file, h('span', { class: 'field-hint' }, T('Ersetzt das Zeichen in den Kopfzeilen und auf der Anmeldeseite. Das Bild wird auf höchstens 512 × 160 Pixel verkleinert.'))), remove,
      h('label', {}, T('Farbe der Kopfzeile'), h('div', { class: 'row' }, picker, color), h('span', { class: 'field-hint' }, T('Gilt für Übersicht und Administration in hellem und dunklem Design; die Schrift passt sich an. Leer = Standard. Knöpfe folgen der Akzentfarbe unten.'))),
      h('label', {}, T('Willkommenstext auf der Übersicht'), banner, h('span', { class: 'field-hint' }, T('Reiner Text, höchstens 1000 Zeichen und 10 Zeilen. Jede Person kann ihn ausblenden; nach einer Änderung erscheint er wieder.'))),
      h('label', {}, T('Eigene Hilfeseite'), helpUrl, h('span', { class: 'field-hint' }, T('Erscheint im Kontomenü und in der Hilfe auf dem Board.'))),
      h('label', {}, T('Beschriftung des Hilfe-Links'), helpLabel),
      h('p', { class: 'muted small' }, T('Logo, Farben und Name der Installation sehen alle, auch ohne Anmeldung. Willkommenstext und Hilfeseite sehen nur Personen mit Konto, Gäste nicht.'))),
    values: () => ({ logo, headerColor: color.value.trim(), banner: banner.value, helpUrl: helpUrl.value.trim(), helpLabel: helpLabel.value }),
  };
}
