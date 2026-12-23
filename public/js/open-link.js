// Fremde Seiten öffnen. Je nach Vorgabe der Administration (Sicherheit → Warnung vor fremden Links) steht davor ein Hinweis mit dem
// echten Ziel: Der Text eines Links kann etwas anderes behaupten. Ausnahmen merkt sich nur dieser Browser, der Server erfährt sie nicht.
import { T } from './i18n.js';
import { h, modal, designReady, linkWarning, personHeader, loadPref, savePref } from './util.js';

const MAX_TRUSTED = 200;
const key = () => {
  const id = personHeader()['X-Vibeboard-User'];
  return id ? 'linkTrust.' + id : null;
};
const trusted = () => {
  const list = key() ? loadPref(key(), []) : [];
  return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
};

export function isForeign(url) {
  try {
    const u = new URL(url, location.href);
    return /^https?:$/.test(u.protocol) && u.origin !== location.origin;
  } catch {
    return false;
  }
}

const go = (url) => window.open(url, '_blank', 'noopener,noreferrer');

// Was an der Adresse auffällt. host kommt vom Browser und steht deshalb in der Form, die er wirklich ansteuert (xn--…).
export function oddities(u) {
  const out = [];
  if (/(^|\.)xn--/.test(u.hostname)) out.push(T('Der Name der Seite enthält Sonderzeichen, die anderen Buchstaben zum Verwechseln ähnlich sehen können. Gezeigt wird deshalb seine technische Schreibweise.'));
  if (u.username || u.password) out.push(T('Vor dem Namen der Seite stehen Anmeldedaten. Damit wird manchmal ein anderes Ziel vorgetäuscht.'));
  if (u.protocol === 'http:') out.push(T('Die Verbindung ist nicht verschlüsselt.'));
  return out;
}

export async function openLink(href) {
  if (!isForeign(href)) return void go(href);
  if (linkWarning() === undefined) await designReady; // Vorgabe noch unterwegs
  const mode = linkWarning(), u = new URL(href, location.href);
  if (mode === 'off') return void go(u.href);
  const odd = oddities(u), mayTrust = mode === 'ask' && !!key() && !u.username && !u.password;
  if (mayTrust && trusted().includes(u.origin)) return void go(u.href);
  const keep = h('input', { type: 'checkbox', id: 'link-trust' });
  const m = modal(T('Fremde Seite öffnen?'), h('div', { class: 'form link-warning', id: 'link-warning' },
    h('p', {}, T('Dieser Link führt zu:')),
    h('p', { class: 'link-host', dir: 'ltr' }, u.host),
    h('p', { class: 'muted small link-full', dir: 'ltr' }, u.href.length > 500 ? u.href.slice(0, 500) + ' …' : u.href),
    odd.map((t) => h('p', { class: 'hint warn' }, '⚠️ ' + t)),
    mayTrust ? h('label', { class: 'check' }, keep, T('Für diese Seite nicht mehr fragen')) : null,
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')),
      h('button', { type: 'button', class: 'btn primary', id: 'link-go', onclick: () => {
        if (mayTrust && keep.checked) savePref(key(), [...trusted().filter((x) => x !== u.origin), u.origin].slice(-MAX_TRUSTED));
        m.close();
        go(u.href);
      } }, T('Seite öffnen')))));
}

// Gewöhnliche Links in Chat, Beschreibungen und Hilfe: Klick, Mittelklick und Enter laufen über denselben Weg
export function guardLinks(doc = document) {
  const on = (e) => {
    if (e.defaultPrevented || (e.type === 'auxclick' && e.button !== 1)) return;
    const a = e.target.closest?.('a[href]');
    if (!a || !isForeign(a.href) || linkWarning() === 'off') return;
    e.preventDefault();
    openLink(a.href);
  };
  doc.addEventListener('click', on);
  doc.addEventListener('auxclick', on);
}
guardLinks();
