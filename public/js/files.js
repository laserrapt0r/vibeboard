// Dateianhänge: hochladen (Werkzeug oder Ablegen auf dem Board), Vorschau der ersten PDF-Seite, Betrachter
// (PDF über pdf.js, Text und Bilder direkt, Ton und Video über den Player des Browsers) und Download. Geprüft wird alles auf dem Server (Typ, Größe, Virenscan).
import { T } from './i18n.js';
import { h, api, ICONS, toast, modal, personHeader, otherUser, FILE_ACCEPT, PICTURE_ACCEPT, MEDIA_ACCEPT, MAX_CARD_FILES, attachable, attachmentsOf, patientFetch, idleHooks } from './util.js';
import { app, getEl, act, updateEl, addElements, makeElement, freeCenter, reveal, fitTo, setSelection, isLocked } from './core.js';
import { load, encode } from './comment-images.js';
import { fileKind, fileSize, mediaKind } from './render.js';

const accepted = () => FILE_ACCEPT + (app.features?.media ? MEDIA_ACCEPT : '');
export const acceptForCards = () => accepted() + PICTURE_ACCEPT;
const TEXT = /\.(txt|md|csv|json)$/i, PICTURE = /\.(png|jpe?g|gif|webp)$/i;
export const fileUrl = (el) => `/api/boards/${encodeURIComponent(app.boardId)}/files/${encodeURIComponent(el.fileId)}`;
// Zum Anzeigen: gilt auch, wenn das Herunterladen eingeschränkt ist
const viewUrl = (el) => fileUrl(el) + '/view';

let pdfjs = null;
async function loadPdfJs() {
  if (!pdfjs) {
    pdfjs = await import('/vendor/pdfjs/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
  }
  return pdfjs;
}

// PDF öffnen – ohne eval (Content-Security-Policy) und ohne nachgeladene Schriften von außen
async function openPdf(data) {
  const lib = await loadPdfJs();
  return lib.getDocument({ data, isEvalSupported: false, disableFontFace: false }).promise;
}

async function renderPage(doc, n, width) {
  const page = await doc.getPage(n);
  const vp1 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: (width / vp1.width) * (window.devicePixelRatio || 1) });
  const c = document.createElement('canvas');
  c.width = Math.ceil(vp.width);
  c.height = Math.ceil(vp.height);
  await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
  return c;
}

// Text in der passenden Kodierung lesen (UTF-8, UTF-16 mit BOM, sonst Windows-1252 wie bei Excel-Exporten)
function decodeText(buf) {
  const b = new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

/* ---------------- Hochladen ---------------- */

// Eine Datei nach der anderen: Der Server nimmt je Person nur eine Aufnahme zugleich an, und so läuft jede mit der vollen Leitung
const WAIT_MS = 5000, WAIT_MAX_MS = 10 * 60000;
let queue = Promise.resolve(), waiting = 0, done = 0;
// Verlassen bräche das Hochladen ab, und die Datei fehlte
addEventListener('beforeunload', (e) => waiting && e.preventDefault());
idleHooks.unsaved.push(() => waiting > 0);
// Was nicht ankam: gesammelt, weil die Meldung zur nächsten Datei die vorige sofort ersetzt
let failed = [];
// at: Punkt auf dem Board (fehlt: Mitte der Ansicht) oder { card } mit der Kennung der Karte, an der die Datei hängen soll
function upload(file, at) {
  waiting++;
  queue = queue.then(() => uploadOne(file, at)).catch((e) => console.error(e)).then(() => {
    waiting--;
    done++;
    if (waiting) return;
    tellFailed(done);
    done = 0;
  });
}

function tellFailed(total) {
  const list = failed;
  failed = [];
  if (!list.length) return;
  const again = list.filter((f) => f.again);
  const text = total === 1 ? list[0].why : [list.every((f) => f.at?.card) ? T`${list.length} von ${total} Dateien hängen nicht an der Karte.` : list.some((f) => f.place) ? T`${list.length} von ${total} Dateien liegen nicht auf dem Board.` : T`${list.length} von ${total} Dateien wurden nicht hochgeladen.`, ...list.slice(0, 3).map((f) => f.why), ...(list.length > 3 ? [T`Und ${list.length - 3} weitere.`] : [])].join(' ');
  toast(text, total === 1 && !list[0].place ? 6000 : 30000, again.length ? { label: T('Erneut versuchen'), onClick: () => {
    const parked = again.filter((f) => f.place);
    for (const f of parked) f.place();
    for (const f of again) if (!f.place) upload(f.file, f.at);
    if (failed.length) tellFailed(parked.length);
  } } : undefined);
}

// Die Sitzung ist zu Ende: Die Ansicht ist verdeckt (idle.js). Meldet sich dieselbe Person wieder an, geht es mit dieser Datei weiter.
async function signedInAgain() {
  const e = await api(`/api/boards/${encodeURIComponent(app.boardId)}`, { quiet: true }).then(() => null, (x) => x);
  if (e?.code !== 'auth') return false;
  await resumed();
  return true;
}

function resumed() {
  return new Promise((go) => {
    const once = () => {
      idleHooks.resume.splice(idleHooks.resume.indexOf(once), 1);
      setTimeout(go, 0);
    };
    idleHooks.resume.push(once);
  });
}

// fetch meldet beim Hochladen keinen Fortschritt, darum XMLHttpRequest. Liefert { status, retryAfter, body }
function send(file, progress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', `/api/boards/${encodeURIComponent(app.boardId)}/files`);
    for (const [k, v] of Object.entries({ 'X-Vibeboard': '1', ...personHeader(), 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) })) x.setRequestHeader(k, v);
    let sent = 0;
    x.upload.onprogress = (e) => {
      sent = e.loaded;
      progress(e.total ? e.loaded / e.total : 0);
    };
    x.onload = () => {
      let body = {};
      try {
        body = JSON.parse(x.responseText);
      } catch { /* etwa die Fehlerseite eines Proxys */ }
      resolve({ status: x.status, text: x.statusText, retryAfter: Number(x.getResponseHeader('Retry-After')) || 0, body });
    };
    x.onerror = () => reject(new Error(sent ? T('Die Verbindung ist beim Hochladen abgebrochen. Bitte versuche es noch einmal.') : T('Keine Verbindung zum Server. Bitte versuche es gleich noch einmal.')));
    x.send(file);
  });
}

async function uploadOne(file, at) {
  const fail = (why, again = false) => failed.push({ file, at, why, again });
  if (app.viewOnly) return fail(T('Du darfst auf diesem Board keine Dateien anhängen.'));
  if (at?.card) {
    if (!attachable(file.name, app.features?.media)) return fail(app.features?.media ? T`„${file.name}“: Dieser Dateityp lässt sich nicht anhängen (PDF, Office, OpenDocument, Text, CSV, JSON, PNG, JPEG, GIF, WebP, MP4, WebM, MOV, MP3, M4A, OGG, WAV).` : T`„${file.name}“: Dieser Dateityp lässt sich nicht anhängen (PDF, Office, OpenDocument, Text, CSV, JSON, PNG, JPEG, GIF, WebP).`);
    if (attachmentsOf(getEl(at.card)).length >= MAX_CARD_FILES) return fail(T`„${file.name}“: Eine Karte fasst höchstens ${MAX_CARD_FILES} Dateien.`);
    if (/\.jpe?g$/i.test(file.name)) {
      try {
        file = await upright(file);
      } catch (e) {
        return fail(`„${file.name}“: ${e.message}`);
      }
    }
  } else if (!/\.[a-z0-9]{1,5}$/i.test(file.name) || !accepted().split(',').some((x) => file.name.toLowerCase().endsWith(x))) {
    return fail(app.features?.media ? T`„${file.name}“: Dieser Dateityp wird nicht unterstützt (PDF, Office, OpenDocument, Text, CSV, JSON, MP4, WebM, MOV, MP3, M4A, OGG, WAV).` : T`„${file.name}“: Dieser Dateityp wird nicht unterstützt (PDF, Office, OpenDocument, Text, CSV, JSON).`);
  }
  const media = mediaKind(file.name);
  // Erst hier: Der Server lehnte eine zu große Aufnahme ohnehin ab, aber die Verbindung bräche mitten im Hochladen ab
  if (media && app.features.mediaMaxMb && file.size > app.features.mediaMaxMb * 1024 * 1024) return fail(T`„${file.name}“: Ton und Video dürfen höchstens ${app.features.mediaMaxMb} MB groß sein.`);
  const say = (text) => toast(waiting > 1 || done ? T`Datei ${done + 1} von ${done + waiting}: ${text}` : text, 60000);
  let info;
  try {
    let shown = -1;
    const progress = (part) => {
      const percent = Math.floor(part * 100 / 5) * 5;
      if (percent === shown) return;
      shown = percent;
      say(percent >= 100 ? T`„${file.name}“ wird geprüft …` : T`„${file.name}“ wird hochgeladen … ${percent} %`);
    };
    for (let end = Date.now() + WAIT_MAX_MS; ;) {
      progress(0);
      const r = await send(file, progress);
      info = r.body;
      if (r.status === 201) break;
      // Jemand anderes hat sich im selben Browser angemeldet: warten, bis diese Person wieder da ist
      const other = r.status === 409 && info.code === 'other_user';
      if (other || (r.status === 401 && !app.guest && Date.now() < end)) {
        if (other) {
          const back = resumed();
          otherUser();
          await back;
        }
        if (other || (await signedInAgain())) end = Date.now() + WAIT_MAX_MS;
        shown = -1;
        await new Promise((next) => setTimeout(next, 1000));
        continue;
      }
      // Kein Platz frei: gleich noch einmal. Eine lange Sperre (zu viele Dateien in einer Stunde) meldet der Server ebenso, darauf wartet niemand
      if (r.status !== 429 || !r.retryAfter || r.retryAfter * 1000 > 6 * WAIT_MS || Date.now() > end) throw new Error(info.error || r.text);
      say(T`„${file.name}“ wartet, bis der Server wieder Dateien annimmt …`);
      shown = -1;
      await new Promise((next) => setTimeout(next, Math.max(WAIT_MS, r.retryAfter * 1000)));
    }
  } catch (e) {
    return fail(`„${file.name}“: ${e.message}`, true);
  }
  place(info, at, file);
}

// Während des Hochladens kann das Bearbeiten gesperrt worden sein: Die Datei ist dann schon gespeichert und lässt sich danach ablegen
function place(info, at, file) {
  if (at?.card) return hang(info, at);
  if (app.viewOnly || !placeFile(info, at, file)) return void failed.push({ why: T`„${info.name}“ ist hochgeladen, liegt aber nicht auf dem Board. Vielleicht ist das Bearbeiten gerade gesperrt.`, again: true, place: () => place(info, at, file) });
  const media = mediaKind(info.name);
  toast(media ? T`„${info.name}“ liegt auf dem Board. Ein Doppelklick spielt die Aufnahme ab.` : T`„${info.name}“ liegt auf dem Board.`, media ? 4000 : 2500);
}

// An die Karte hängen. Sie kann inzwischen gelöscht, gesperrt, umgewandelt oder voll sein: Die Datei ist gespeichert, ein neuer Versuch hängt sie an.
function hang(info, at) {
  const el = getEl(at.card);
  if (app.viewOnly || el?.type !== 'card' || el.hidden || isLocked(el) || attachmentsOf(el).length >= MAX_CARD_FILES) {
    return void failed.push({ at, why: T`„${info.name}“ ist hochgeladen, hängt aber nicht an der Karte. Vielleicht ist sie gerade gesperrt, gelöscht oder voll.`, again: true, place: () => hang(info, at) });
  }
  act(() => updateEl(el.id, { [`af_${info.id}`]: { at: info.at, mime: info.mime, name: info.name, size: info.size } }));
  toast(T`„${info.name}“ hängt an der Karte.`, 2500);
}

// Fotos tragen ihre Drehung in den Begleitdaten, die der Server entfernt: Hier steht das Bild aufrecht, bevor es hinausgeht
const MAX_SIDE = 4096;
async function upright(file) {
  const img = await load(file), f = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * f));
  c.height = Math.max(1, Math.round(img.naturalHeight * f));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new File([await encode(c, 'image/jpeg')], file.name, { type: 'image/jpeg' });
}

/** Dateien nacheinander hochladen und an diese Karte hängen */
export const attachFiles = (files, card) => files.forEach((f) => upload(f, { card }));
app.on('attachFiles', attachFiles);

// Kachel zur gespeicherten Datei anlegen
function placeFile(info, at, file) {
  const [w, hgt] = { video: [320, 224], audio: [260, 140] }[mediaKind(info.name)] || [220, 260];
  const p = at || freeCenter(w, hgt);
  const el = makeElement('file', p.x - w / 2, p.y - hgt / 2, { w, h: hgt, fileId: info.id, name: info.name, mime: info.mime, size: info.size });
  if (!addElements([el]).length) return false;
  if (!at) reveal(el);
  if (file && /\.pdf$/i.test(info.name)) makePreview(el, file).catch(() => {});
  return true;
}

// Vorschau der ersten Seite (PNG) – wird auf dem Server wie jedes Bild geprüft
async function makePreview(el, file) {
  const doc = await openPdf(new Uint8Array(await file.arrayBuffer()));
  const c = await renderPage(doc, 1, 420);
  const url = c.toDataURL('image/png');
  const r = await patientFetch(`${fileUrl(el)}/preview`, { method: 'PUT', credentials: 'same-origin', headers: { 'X-Vibeboard': '1', ...personHeader(), 'Content-Type': 'text/plain' }, body: url });
  if (!r.ok) return;
  const cur = getEl(el.id);
  if (cur) act(() => updateEl(el.id, { preview: true, pages: doc.numPages }));
}

const picker = h('input', { type: 'file', accept: FILE_ACCEPT, multiple: true, style: { display: 'none' } });
document.body.append(picker);
picker.addEventListener('change', () => {
  [...picker.files].forEach((f) => upload(f));
  picker.value = '';
});

/* ---------------- Seiten auf das Board legen ---------------- */

const OFFICE = /\.(docx?|xlsx?|pptx?|odt|ods|odp)$/i;
const MAX_PAGES = 50;
const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const PAGE_WIDTH = 900;
const PAGES_PER_ROW = 4;
const PAGE_GAP = 40;
let converter = false;
api('/api/config', { quiet: true }).then((c) => (converter = !!c.officeConverter)).catch(() => {});

async function pdfBytes(el) {
  const pdf = /\.pdf$/i.test(el.name || '');
  const r = await patientFetch(pdf ? viewUrl(el) : fileUrl(el) + '/pdf', { credentials: 'same-origin' });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || T('Die Datei ist auf diesem Board nicht vorhanden.'));
  return new Uint8Array(await r.arrayBuffer());
}

// Jede Seite wird ein gesperrtes Bild in einem Frame: Darauf lässt sich kommentieren, zeichnen und der Frame kann zur Prüfung
async function placePages(el) {
  toast(T`„${el.name}“ wird vorbereitet …`, 3000);
  let doc;
  try {
    doc = await openPdf(await pdfBytes(el));
  } catch (e) {
    return toast(e.name === 'InvalidPDFException' ? T('Die PDF-Datei konnte nicht gelesen werden.') : e.message, 6000);
  }
  let n = 1;
  try {
    await layPages(el, doc, (page) => (n = page));
  } catch (e) {
    console.error(e);
    toast(T`Seite ${n} ließ sich nicht darstellen, vielleicht reicht der Arbeitsspeicher nicht. Es liegt nichts davon auf dem Board.`, 7000);
  }
}
async function layPages(el, doc, onPage) {
  const pages = Math.min(doc.numPages, MAX_PAGES);
  const images = [];
  let rowH = 0, x = 0, y = 0, width = 0, height = 0;
  for (let n = 1; n <= pages; n++) {
    onPage(n);
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const c = await renderPage(doc, n, PAGE_WIDTH);
    const dispH = Math.round(vp.height * (PAGE_WIDTH / vp.width));
    if ((n - 1) % PAGES_PER_ROW === 0 && n > 1) {
      x = 0;
      y += rowH + PAGE_GAP;
      rowH = 0;
    }
    // Seiten mit vielen Bildern sparsamer speichern
    let src = c.toDataURL('image/jpeg', 0.85);
    if (src.length > MAX_PAGE_BYTES) src = c.toDataURL('image/jpeg', 0.6);
    if (!src.startsWith('data:image/')) throw new Error('canvas'); // zu große Leinwand: Der Browser liefert „data:,“
    images.push({ ...makeElement('image', 0, 0, { src, name: T`Seite ${n}`, fileRef: el.fileId, locked: true }), x, y, w: PAGE_WIDTH, h: dispH });
    x += PAGE_WIDTH + PAGE_GAP;
    rowH = Math.max(rowH, dispH);
    width = Math.max(width, x - PAGE_GAP);
    height = y + rowH;
  }
  const pad = 40;
  const at = { x: el.x + el.w + 80, y: el.y };
  const frame = { ...makeElement('frame', 0, 0, { title: el.name }), x: at.x, y: at.y, w: width + pad * 2, h: height + pad * 2 };
  for (const img of images) {
    img.x += at.x + pad;
    img.y += at.y + pad;
  }
  layDown(frame, images, doc.numPages);
}

function layDown(frame, images, total) {
  const pages = images.length;
  if (app.viewOnly || !addElements([frame, ...images]).length) {
    toast(T('Die Seiten liegen nicht auf dem Board. Vielleicht ist das Bearbeiten gerade gesperrt.'), 30000, { label: T('Erneut versuchen'), onClick: () => layDown(frame, images, total) });
    return;
  }
  setSelection([frame.id]);
  fitTo({ x: frame.x, y: frame.y, w: frame.w, h: frame.h }, { maxZ: 1 });
  toast(total > pages ? T`Die ersten ${pages} von ${total} Seiten liegen auf dem Board.` : pages === 1 ? T('1 Seite liegt auf dem Board.') : T`${pages} Seiten liegen auf dem Board.`, 5000);
}

app.on('pickFile', () => {
  picker.accept = accepted();
  picker.click();
});
app.on('dropFile', (f, at) => upload(f, at));
// Von einer Webadresse: Die Datei liegt schon auf dem Server, für die Vorschau holt sie der Browser einmal
app.on('fileStored', async (info, at) => {
  let blob = null;
  if (/\.pdf$/i.test(info.name)) {
    const r = await patientFetch(viewUrl({ fileId: info.id }), { credentials: 'same-origin' }).catch(() => null);
    if (r?.ok) blob = await r.blob();
  }
  place(info, at, blob);
  if (failed.length && !waiting) tellFailed(1);
});

/* ---------------- Betrachter ---------------- */

// Nur 404 heißt, dass es die Datei nicht gibt. Bei anderem sagt der Server, woran es liegt.
async function viewBytes(el) {
  const r = await patientFetch(viewUrl(el), { credentials: 'same-origin' });
  if (r.ok) return r.arrayBuffer();
  const { error } = await r.json().catch(() => ({}));
  throw Object.assign(new Error('view'), { told: r.status === 404 ? T('Die Datei ist auf diesem Board nicht vorhanden.') : error });
}

// Ton oder Video mit den Bedienelementen des Browsers. Nichts spielt von selbst; den Inhalt holt der Browser stückweise.
function player(el, kind, fallback) {
  const media = h(kind, { class: 'file-media', controls: true, preload: 'metadata', playsInline: true, 'aria-label': el.alt || el.name || T('Aufnahme') });
  if (!app.canCopy) media.setAttribute('controlsList', 'nodownload');
  // Nicht jeder Browser spielt jede Aufnahme (vor allem MOV): dann bleibt sie eine gewöhnliche Datei
  media.addEventListener('error', () => media.replaceWith(fallback()), { once: true });
  media.src = fileUrl(el) + '/media';
  return media;
}

app.on('openFile', (id) => {
  const el = getEl(id);
  if (el && !el.hidden) showFile(el);
});

/** Eine Datei ansehen. el: Kachel oder Anhang einer Karte (attachmentsOf) mit fileId, name und size */
export async function showFile(el) {
  const [label, color] = fileKind(el.name);
  const body = h('div', { class: 'file-viewer' });
  const dl = h('a', { class: 'btn small primary', href: el.fileId ? fileUrl(el) : '#', download: el.name || T('datei') }, h('span', { html: ICONS.download }), T('Herunterladen'));
  modal(el.name || T('Datei'), h('div', {},
    h('div', { class: 'row' }, h('span', { class: 'file-kind', style: { background: color } }, label), h('span', { class: 'muted' }, fileSize(el.size) + (el.pages ? T` · Seiten: ${el.pages}` : '')),
      h('span', { class: 'spacer' }), !el.fileId ? null : app.canCopy ? dl : h('span', { class: 'muted small' }, T('Herunterladen hat der Besitzer eingeschränkt'))),
    body), { wide: true });
  if (!el.fileId) {
    body.append(h('p', { class: 'muted pad' }, T('Die Datei ist auf diesem Board nicht vorhanden (z. B. aus einem Import ohne Anhänge).')));
    return;
  }
  const media = mediaKind(el.name);
  if (media) {
    body.append(player(el, media, () => h('div', { class: 'file-noprev' }, h('span', { class: 'file-kind big', style: { background: color } }, label),
      h('p', { class: 'muted' }, app.canCopy ? T('Dieser Browser kann die Aufnahme nicht abspielen. Du kannst sie herunterladen und mit einem anderen Programm öffnen.') : T('Dieser Browser kann die Aufnahme nicht abspielen.')))));
    return;
  }
  try {
    if (/\.pdf$/i.test(el.name || '')) {
      body.append(h('p', { class: 'muted small' }, T('Vorschau wird geladen …')));
      const doc = await openPdf(new Uint8Array(await viewBytes(el)));
      body.innerHTML = '';
      const width = Math.min(860, body.clientWidth || 760);
      const max = Math.min(doc.numPages, 50);
      for (let n = 1; n <= max; n++) {
        if (!document.body.contains(body)) return; // Dialog geschlossen
        const c = await renderPage(doc, n, width);
        c.className = 'pdf-page';
        c.style.width = width + 'px';
        c.setAttribute('aria-label', T`Seite ${n}`);
        body.append(c);
      }
      if (doc.numPages > max) body.append(h('p', { class: 'muted pad' }, app.canCopy ? T`Vorschau zeigt die ersten ${max} von ${doc.numPages} Seiten – die vollständige Datei gibt es per Download.` : T`Vorschau zeigt die ersten ${max} von ${doc.numPages} Seiten.`));
    } else if (PICTURE.test(el.name || '')) {
      const url = URL.createObjectURL(new Blob([await viewBytes(el)])), done = () => URL.revokeObjectURL(url);
      const img = h('img', { class: 'comment-image-full', alt: el.alt || el.name });
      img.src = url;
      await img.decode().finally(done);
      body.append(img);
    } else if (TEXT.test(el.name || '')) {
      const txt = decodeText(await viewBytes(el));
      body.append(h('pre', { class: 'file-text' }, txt.slice(0, 200000) + (txt.length > 200000 ? '\n…' : '')));
    } else {
      body.append(h('div', { class: 'file-noprev' }, h('span', { class: 'file-kind big', style: { background: color } }, label),
        h('p', { class: 'muted' }, el.type === 'file' && converter && !app.viewOnly && OFFICE.test(el.name || '') ? T('Über „Seiten auf das Board legen“ wird die Datei umgewandelt und lässt sich direkt auf dem Board prüfen.') : !app.canCopy ? T('Für Office-Dateien gibt es im Browser keine Vorschau.') : T('Für Office-Dateien gibt es im Browser keine Vorschau. Lade die Datei herunter und öffne sie mit deinem Office-Programm.'))));
    }
  } catch (e) {
    body.innerHTML = '';
    body.append(h('p', { class: 'muted pad' }, e.told ? e.told : !app.canCopy ? T('Die Vorschau konnte nicht angezeigt werden.') : T('Die Vorschau konnte nicht angezeigt werden. Die Datei lässt sich aber herunterladen.')));
  }
}

// Kontextleiste: Öffnen und Herunterladen
app.on('ctxItems', (items, sel, { one }) => {
  if (!one || one.type !== 'file') return;
  items.push({ label: mediaKind(one.name) ? T('Abspielen (Doppelklick)') : T('Öffnen / Vorschau (Doppelklick)'), icon: mediaKind(one.name) ? 'play' : 'search', onClick: () => app.emit('openFile', one.id) });
  if (one.fileId && !app.viewOnly && (/\.pdf$/i.test(one.name || '') || (converter && OFFICE.test(one.name || '')))) {
    items.push({ label: T('Seiten auf das Board legen'), icon: 'layers', onClick: () => placePages(one) });
  }
  if (one.fileId && app.canCopy) {
    items.push({ label: T('Herunterladen'), icon: 'download', onClick: () => {
      const a = h('a', { href: fileUrl(one), download: one.name || T('datei') });
      document.body.append(a);
      a.click();
      a.remove();
    } });
  }
});
