// Prüfungen: Frames und Dateien Prüfenden vorlegen, Entscheidungen sammeln und den Stand sichtbar machen
import { T, LOCALE } from './i18n.js';
import { h, api, toast, modal, confirmDialog, ICONS } from './util.js';
import { app, getEl, fitTo, setSelection, scheduleRender, markDirty } from './core.js';
import { currentSidePanel, renderSidePanel, toggleSidePanel, exportable, exportReviewedPdf } from './ui.js';
import { avatar } from './avatars.js';

const STATUS = {
  open: [T('In Prüfung'), 'warn'],
  approved: [T('Genehmigt'), 'ok'],
  changes: [T('Mit Änderungen angenommen'), 'ok'],
  rejected: [T('Abgelehnt'), 'bad'],
  outdated: [T('Geändert nach Prüfung'), 'warn'],
  missing: [T('Element gelöscht'), 'off'],
};
const base = () => `/api/boards/${encodeURIComponent(app.boardId)}/reviews`;
const DECIDED = {
  approved: { done: T('hat genehmigt'), old: T('hat einen älteren Stand genehmigt'), toast: T('Genehmigt'), button: T('Genehmigen'), label: T('Anmerkung (optional)'), title: (r) => T`„${r.title}“ genehmigen` },
  changes: { done: T('hat mit Änderungen angenommen'), toast: T('Mit Änderungen angenommen'), button: T('Mit Änderungen annehmen'), label: T('Was soll sich noch ändern?'), title: (r) => T`„${r.title}“ mit Änderungen annehmen`, needsNote: true },
  rejected: { done: T('hat abgelehnt'), toast: T('Abgelehnt'), button: T('Ablehnen'), label: T('Begründung'), title: (r) => T`„${r.title}“ ablehnen`, needsNote: true },
};
const decided = (p, none) => (p.decision === 'approved' && p.outdated ? DECIDED.approved.old : DECIDED[p.decision]?.done || none);
let focusId = null; // Prüfung, zu der gerade gesprungen wurde

export async function loadReviews() {
  if (app.guest) return;
  try {
    const { reviews } = await api(base(), { quiet: true });
    const before = [...(app.reviews?.keys() || [])];
    app.reviews = new Map(reviews.map((r) => [r.elementId, r]));
    const held = String(app.reviewHolds || '');
    app.reviewHolds = reviews.filter((r) => r.holds).map((r) => r.elementId);
    [...before, ...app.reviews.keys()].forEach(markDirty);
    if (held !== String(app.reviewHolds)) app.emit('selection'); // Werkzeuge der Auswahl hängen an der Sperre
    scheduleRender(true);
    if (currentSidePanel() === 'reviews') renderSidePanel();
  } catch {
    /* ohne Prüfungen weiterarbeiten */
  }
}

// Liefert, ob es geklappt hat. err: Fehlerzeile eines Dialogs, sonst erscheint die Meldung als Hinweis
async function send(run, message, err = null) {
  try {
    await run();
  } catch (e) {
    if (!err) toast(e.message, 6000);
    else {
      err.textContent = e.message;
      err.classList.remove('hidden');
    }
    return false;
  }
  if (message) toast(message);
  await loadReviews();
  return true;
}
const errorLine = () => h('div', { class: 'form-error hidden', role: 'alert' });

const ROLE_NAME = { owner: T('Besitzer'), editor: T('Bearbeiten'), commenter: T('Kommentieren'), viewer: T('Ansehen') };

export async function requestReview(el) {
  // Entscheiden braucht mindestens das Recht zu kommentieren: Wer nur ansehen darf, ist sichtbar, aber nicht wählbar
  const people = (await api(`/api/boards/${app.boardId}/people?roles=1`)).people.filter((p) => !p.guest);
  const boxes = people.map((p) => ({ p, cb: h('input', { type: 'checkbox', value: p.id, disabled: p.role === 'viewer' }) }));
  const note = h('textarea', { rows: 3, maxlength: 2000 });
  const due = h('input', { type: 'date' });
  const locked = h('input', { type: 'checkbox' });
  const err = errorLine();
  const form = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    const reviewers = boxes.filter((b) => b.cb.checked).map((b) => b.p.id);
    if (!reviewers.length) {
      err.textContent = T('Bitte wähle mindestens eine prüfende Person aus.');
      return err.classList.remove('hidden');
    }
    try {
      await api(base(), { method: 'POST', body: { elementId: el.id, reviewers, note: note.value, due: due.value, locked: locked.checked } });
    } catch (ex) {
      // Dialog bleibt offen, damit Hinweis und Datum nicht verloren gehen
      err.textContent = ex.message;
      return err.classList.remove('hidden');
    }
    toast(T('Prüfung angefordert'));
    await loadReviews();
    m.close();
    toggleReviews(true);
  } },
  h('fieldset', { class: 'plain' }, h('legend', {}, T('Prüfende Personen')),
    h('div', { class: 'check-grid' }, boxes.map((b) => h('label', { class: 'check' + (b.cb.disabled ? ' muted' : '') }, b.cb, b.p.displayName, h('span', { class: 'muted small' }, ' · ' + (ROLE_NAME[b.p.role] || '') + (b.cb.disabled ? T(' – kann nicht prüfen') : '')))))),
  h('label', {}, T('Hinweis an die Prüfenden (optional)'), note),
  h('label', {}, T('Bis wann (optional)'), due, h('span', { class: 'field-hint' }, T('Nach Ablauf erinnern wir einmal alle, die noch nicht entschieden haben.'))),
  h('label', { class: 'check' }, locked, T('Inhalt bis zur Entscheidung sperren')),
  h('p', { class: 'field-hint' }, T('Solange geprüft wird, kann niemand den Inhalt ändern, auch du nicht. Kommentieren geht weiter. Aufheben können die Sperre du, der Besitzer und Moderierende.')),
  err,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Anfordern'))));
  const m = modal(T`Prüfung anfordern: ${el.title || el.name || T('Frame')}`, form);
}

function decide(r, decision) {
  const comment = h('textarea', { rows: 3, maxlength: 2000, required: !!DECIDED[decision].needsNote });
  const err = errorLine();
  const form = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    // Nach einem Fehler bleibt der Dialog offen, damit die Begründung nicht verloren geht
    if (await send(() => api(`${base()}/${r.id}/decision`, { method: 'POST', body: { decision, comment: comment.value } }), DECIDED[decision].toast, err)) m.close();
  } },
  h('label', {}, DECIDED[decision].label, comment),
  err,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')),
    h('button', { type: 'submit', class: 'btn ' + (decision === 'rejected' ? 'danger' : 'primary') }, DECIDED[decision].button)));
  const m = modal(DECIDED[decision].title(r), form);
  comment.focus();
}

function restart(r) {
  const note = h('textarea', { rows: 3, maxlength: 2000 });
  // Eine laufende Frist gilt weiter, solange sie niemand ändert; eine verstrichene entfällt
  const due = h('input', { type: 'date', value: r.due && r.due >= new Date().toISOString().slice(0, 10) ? r.due : '' });
  const err = errorLine();
  const form = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    if (await send(() => api(`${base()}/${r.id}/restart`, { method: 'POST', body: { note: note.value, due: due.value } }), T('Erneut vorgelegt'), err)) m.close();
  } },
  h('p', { class: 'muted small' }, T('Die bisherigen Entscheidungen bleiben als frühere Runde sichtbar. Die Prüfenden entscheiden neu.')),
  h('label', {}, T('Hinweis an die Prüfenden (optional)'), note),
  h('label', {}, T('Bis wann (optional)'), due),
  err,
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => m.close() }, T('Abbrechen')), h('button', { type: 'submit', class: 'btn primary' }, T('Erneut vorlegen'))));
  const m = modal(T`„${r.title || T('Ohne Titel')}“ erneut vorlegen`, form);
  note.focus();
}

const when = (t) => new Date(t).toLocaleDateString(LOCALE);

function pastRounds(r) {
  if (!r.rounds?.length) return null;
  return h('details', { class: 'review-rounds' }, h('summary', { class: 'small' }, r.rounds.length === 1 ? T('1 frühere Runde') : T`${r.rounds.length} frühere Runden`),
    r.rounds.map((o) => h('div', { class: 'review-round' },
      h('div', { class: 'muted small' }, o.closedBy ? T`Runde ${o.round} · ${when(o.closedAt)} erneut vorgelegt von ${o.closedBy}` : T`Runde ${o.round} · ${when(o.closedAt)} erneut vorgelegt`),
      o.note ? h('p', { class: 'small' }, o.note) : null,
      h('ul', { class: 'review-people' }, o.people.map((p) => h('li', {},
        avatar(p.id, p.name, p.color),
        h('span', {}, p.name), ' ',
        h('span', { class: 'muted small' }, decided(p, T('hat nicht entschieden'))),
        p.comment ? h('div', { class: 'small' }, p.comment) : null))))));
}

function renderPanel(side, close) {
  const list = [...(app.reviews?.values() || [])];
  side.append(h('div', { class: 'side-head' }, h('h3', {}, T('Prüfungen')), h('span', { class: 'spacer' }), close));
  if (!list.length) side.append(h('p', { class: 'muted pad' }, (app.viewOnly ? T('Noch keine Prüfungen.') : T('Noch keine Prüfungen. Wähle einen Frame oder eine Datei aus und fordere im Kontextmenü eine Prüfung an.'))));
  const me = String(app.user.id);
  for (const r of list) {
    const [label, cls] = STATUS[r.status];
    const mine = r.people.find((p) => p.id === me);
    const manage = r.byId === me || app.role === 'owner';
    const el = getEl(r.elementId);
    const item = h('section', { class: 'review-item' + (focusId === r.elementId ? ' focus' : ''), 'data-review': r.elementId },
      h('button', { class: 'review-title', disabled: !el, onclick: () => {
        setSelection([r.elementId]);
        fitTo({ x: el.x, y: el.y, w: el.w, h: el.h }, { pad: 60, maxZ: 2 });
      } }, r.title || T('Ohne Titel')),
      h('div', { class: 'row wrap' }, h('span', { class: 'pill ' + cls }, label),
        r.holds ? h('span', { class: 'pill off review-held' }, h('span', { html: ICONS.lock }), T('gesperrt')) : null),
      r.due ? h('div', { class: 'muted small' }, T`bis ${new Date(r.due + 'T00:00').toLocaleDateString(LOCALE)}`) : null,
      r.note ? h('p', { class: 'small' }, r.note) : null,
      h('ul', { class: 'review-people' }, r.people.map((p) => h('li', {},
        avatar(p.id, p.name, p.color),
        h('span', {}, p.name), ' ',
        h('span', { class: 'muted small' }, decided(p, T('steht aus'))),
        p.comment ? h('div', { class: 'small' }, p.comment) : null))),
      pastRounds(r),
      h('div', { class: 'row wrap' },
        mine && !app.guest && !app.archived ? h('button', { class: 'btn small primary', onclick: () => decide(r, 'approved') }, T('Genehmigen')) : null,
        mine && !app.guest && !app.archived ? h('button', { class: 'btn small', onclick: () => decide(r, 'changes') }, T('Mit Änderungen annehmen')) : null,
        mine && !app.guest && !app.archived ? h('button', { class: 'btn small', onclick: () => decide(r, 'rejected') }, T('Ablehnen')) : null,
        manage && !app.viewOnly && r.status !== 'open' ? h('button', { class: 'btn small', onclick: () => restart(r) }, T('Erneut vorlegen')) : null,
        r.status === 'approved' && el?.type === 'frame' && app.canCopy && exportable().slides.some((f) => f.id === el.id) ? h('button', { class: 'btn small', onclick: () => approvedPdf(r) }, T('Genehmigte Fassung als PDF')) : null,
        !app.viewOnly && (manage ? r.holds || r.status === 'open' : app.isFacilitator && r.holds) ? h('button', { class: 'btn small', onclick: () => send(() => api(`${base()}/${r.id}`, { method: 'PATCH', body: { locked: !r.locked } }), r.locked ? T('Sperre aufgehoben') : T('Inhalt gesperrt')) }, r.locked ? T('Sperre aufheben') : T('Inhalt sperren')) : null,
        manage && !app.viewOnly ? h('button', { class: 'btn small danger', onclick: async () => {
          if (await confirmDialog(T('Prüfung entfernen'), T('Die Prüfung mit allen Entscheidungen wird gelöscht.'), T('Entfernen'), true)) send(() => api(`${base()}/${r.id}`, { method: 'DELETE' }));
        } }, T('Entfernen')) : null));
    side.append(item);
    if (focusId === r.elementId) requestAnimationFrame(() => item.scrollIntoView({ block: 'nearest' }));
  }
}

// Der Export zeigt den heutigen Inhalt. Deshalb erst nachfragen, ob er noch der genehmigte ist.
async function approvedPdf(r) {
  try {
    await app.sync.flush();
    await loadReviews();
    if (app.reviews?.get(r.elementId)?.status !== 'approved') return toast(T('Der Inhalt wurde nach der Genehmigung geändert. Die genehmigte Fassung lässt sich nicht mehr exportieren.'), 5000);
    if (!(await exportReviewedPdf(r.elementId, r.title || T('Ohne Titel')))) toast(T('Nichts zu exportieren'));
  } catch (e) {
    toast(T('Export fehlgeschlagen: ') + e.message);
  }
}

function toggleReviews(open) {
  if (open && currentSidePanel() === 'reviews') return renderSidePanel();
  toggleSidePanel('reviews');
}

// Sprung aus „Meine Aufgaben“ oder einer Benachrichtigung: Panel auf, Element zeigen
async function jumpToReview(elementId) {
  await loadReviews();
  const r = app.reviews?.get(elementId);
  if (!r) return toast(T('Diese Prüfung gibt es nicht mehr oder du darfst sie nicht sehen.'), 5000);
  focusId = elementId;
  toggleReviews(true);
  const el = getEl(elementId);
  if (!el) return;
  setSelection([elementId]);
  fitTo({ x: el.x, y: el.y, w: el.w, h: el.h }, { pad: 60, maxZ: 2 });
}

function fromHash() {
  const m = /^#review=([\w-]{1,64})$/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  jumpToReview(m[1]);
}

let firstLoad = true;
app.on('reviewsChanged', loadReviews);
app.on('openReview', jumpToReview);
app.on('loaded', () => {
  loadReviews();
  if (firstLoad) fromHash();
  firstLoad = false;
});
window.addEventListener('hashchange', fromHash);

app.on('renderPanel', (kind, side, close) => {
  if (kind === 'reviews') renderPanel(side, close);
});

const reviewable = (el) => !!el && ['frame', 'file'].includes(el.type) && !app.viewOnly && !app.guest && el.kind !== 'topic';
const reviewLabel = (el) => (app.reviews?.get(el.id) ? T('Prüfung anzeigen') : T('Prüfung anfordern'));
const openReview = (el) => (app.reviews?.get(el.id) ? toggleReviews(true) : requestReview(el));

app.on('ctxItems', (items, sel, { one }) => {
  if (reviewable(one)) items.push({ label: reviewLabel(one), icon: 'check', group: 'collab', onClick: () => openReview(one) });
});
