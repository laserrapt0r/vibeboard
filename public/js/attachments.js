// Anhangsliste: alle Dateien des Boards mit Größe, Herkunft und Fundstellen. Was jemand sehen und löschen darf, entscheidet der Server.
import { T, LOCALE } from './i18n.js';
import { h, api, modal, toast, confirmDialog, ICONS } from './util.js';
import { app, stage, getEl, bounds, fitTo, setSelection, revealFolded } from './core.js';
import { fileKind, fileSize } from './render.js';

const listUrl = () => `/api/boards/${encodeURIComponent(app.boardId)}/files`;
const when = (v) => new Date(v).toLocaleString(LOCALE, { dateStyle: 'medium', timeStyle: 'short' });

app.on('openFiles', () => {
  const list = h('ul', { class: 'file-list' });
  const hint = h('p', { class: 'muted' }, T('Wird geladen …'));
  const m = modal(T('Dateien auf diesem Board'), h('div', {}, hint, list), { wide: true });

  const jump = (id) => {
    const el = getEl(id);
    if (!el || el.hidden) {
      toast(T('Dieses Element gibt es nicht mehr.'));
      return fill();
    }
    m.close();
    revealFolded(id);
    setSelection([id]);
    fitTo(bounds(el), { maxZ: 1.5, pad: 200 });
    stage.focus({ preventScroll: true });
    return undefined;
  };

  const remove = async (f) => {
    const n = f.places.length;
    const cards = f.places.filter((id) => getEl(id)?.type === 'card').length, tiles = n - cards;
    const used = n === 0 ? T('Die Datei liegt zurzeit nicht auf dem Board.') : [tiles === 0 ? '' : tiles === 1 ? T('Das Element mit dieser Datei verschwindet vom Board.') : T`Die ${tiles} Elemente mit dieser Datei verschwinden vom Board.`,
      cards === 0 ? '' : cards === 1 ? T('Die Karte, an der sie hängt, bleibt ohne diesen Anhang stehen.') : T`Die ${cards} Karten, an denen sie hängt, bleiben ohne diesen Anhang stehen.`].filter(Boolean).join(' ');
    if (!(await confirmDialog(T('Datei löschen'), `${T`„${f.name}“ ist danach für niemanden mehr abrufbar.`} ${used} ${T('Rückgängig holt die Datei nicht zurück. Kopien des Boards behalten ihre eigene.')}`, T('Löschen'), true))) return;
    const call = (force) => api(`${listUrl()}/${encodeURIComponent(f.id)}?elements=${n ? 1 : 0}${force ? '&force=1' : ''}`, { method: 'DELETE' });
    try {
      try {
        await call(false);
      } catch (e) {
        if (e.code !== 'file_kept') throw e;
        if (!(await confirmDialog(T('Trotzdem löschen?'), T('Eine gespeicherte Version oder ein gelöschtes Element braucht diese Datei noch. Stellst du es später wieder her, fehlt sie dort.'), T('Trotzdem löschen'), true))) return;
        await call(true);
      }
      toast(T('Datei gelöscht'));
    } catch (e) {
      toast(e.message, 6000);
    }
    fill();
  };

  const row = (f) => {
    const [label, color] = fileKind(f.name);
    const n = f.places.length;
    return h('li', {},
      h('span', { class: 'file-kind', style: { background: color }, 'aria-hidden': 'true' }, label),
      h('div', { class: 'file-info' }, h('b', {}, f.name),
        h('span', { class: 'muted small' }, [fileSize(f.size), f.by, when(f.createdAt)].filter(Boolean).join(' · ')),
        n ? h('div', { class: 'file-places' }, f.places.map((id, i) => h('button', { type: 'button', class: 'btn small', 'aria-label': n === 1 ? T`${f.name}: zum Element springen` : T`${f.name}: zur Fundstelle ${i + 1} springen`, onclick: () => jump(id) }, n === 1 ? T('Zum Element') : T`Fundstelle ${i + 1}`)))
          : h('span', { class: 'muted small' }, T('Zurzeit nicht auf dem Board'))),
      app.canCopy ? h('a', { class: 'btn small', href: `${listUrl()}/${encodeURIComponent(f.id)}`, download: f.name, 'aria-label': T`${f.name} herunterladen` }, h('span', { html: ICONS.download }), T('Herunterladen')) : null,
      f.canDelete ? h('button', { type: 'button', class: 'btn small danger', 'aria-label': T`${f.name} löschen`, onclick: () => remove(f) }, T('Löschen')) : null);
  };

  async function fill() {
    let files;
    try {
      ({ files } = await api(listUrl()));
    } catch (e) {
      hint.textContent = e.message;
      return;
    }
    const total = files.reduce((s, f) => s + f.size, 0);
    hint.textContent = !files.length ? T('Auf diesem Board gibt es keine Dateien.') : files.length === 1 ? T`1 Datei, ${fileSize(total)}` : T`${files.length} Dateien, zusammen ${fileSize(total)}`;
    list.replaceChildren(...files.map(row));
  }
  fill();
});
