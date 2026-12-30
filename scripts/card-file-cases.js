'use strict';
// Fälle zu Dateien an Karten gegen Server und Datenbank, aufgerufen aus test-access.js: Wer eine Datei öffnet, was mitkopiert wird und was der Virenscanner
// zu sehen bekommt. Regeln beim Anhängen und Entfernen stehen in test-board-ops.js, das Aufräumen in data-live-cases.js.
const http = require('http');
const net = require('net');
const path = require('path');
const { execFile } = require('child_process');

// PNG mit einem Text hinter dem Kopf (IHDR ist der erste Block, 25 Byte lang)
function withNote(png, text) {
  const note = Buffer.alloc(12 + Buffer.byteLength(text));
  note.writeUInt32BE(Buffer.byteLength(text), 0);
  note.write('tEXt' + text, 4, 'latin1');
  return Buffer.concat([png.subarray(0, 33), note, png.subarray(33)]);
}

async function cardFiles(tools) {
  const { BASE, check, ownBoard, pollClient, people, Person, PNG, leaks, SECRET } = tools;
  const { admin, owner, editor, viewer, commenter, stranger, anon } = people, db = require('../lib/db');
  const png = Buffer.from(PNG.split(',')[1], 'base64');
  const { id, url } = await ownBoard(owner, 'Karten mit Dateien');
  for (const role of ['editor', 'commenter', 'viewer']) await owner.json('POST', `${url}/members`, { email: `${role}@example.org`, role, notify: false });
  const { token } = await owner.json('POST', `${url}/guest-links`, { role: 'viewer', days: 7 });
  const guest = new Person('kartengast');
  await guest.json('POST', '/api/guest/join', { token, name: 'Besuch', consent: true });
  const upload = async (p, name, bytes, at = url) => {
    const r = await fetch(`${BASE}${at}/files`, { method: 'POST', body: bytes, headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/octet-stream', 'X-File-Name': name, Cookie: p.cookie || '' } });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const store = async (p, name, bytes, at) => {
    const r = await upload(p, name, bytes, at);
    if (r.status !== 201) throw new Error(`${name}: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const get = async (p, fid, suffix = '', at = url) => {
    const r = await fetch(`${BASE}${at}/files/${fid}${suffix}`, { headers: { Cookie: p.cookie || '' } });
    return { status: r.status, head: r.headers, body: Buffer.from(await r.arrayBuffer()) };
  };

  /* ---- Annehmen: Bilder ohne Begleitdaten, kein SVG, Inhalt vor Endung ---- */
  for (const p of [viewer, commenter, guest, stranger, anon]) check([401, 403].includes((await upload(p, 'a.png', png)).status), `Kartendateien: ${p.name} lädt hoch`);
  for (const [name, bytes] of [['a.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>'], ['a.png', '<svg xmlns="http://www.w3.org/2000/svg"/>'], ['a.jpg', png], ['a.pdf', png], ['a.png', '%PDF-1.4 x'], ['a.png', png.subarray(0, 40)]]) check((await upload(editor, name, bytes)).status === 415, `Kartendateien: ${name} mit falschem Inhalt angenommen`);
  const image = await store(editor, 'Foto.png', withNote(png, 'Ort: 48.1, 11.5')), seen = await get(viewer, image.id, '/view');
  check(image.mime === 'image/png' && image.size === png.length && Number.isInteger(image.at), `Kartendateien: Angaben → ${JSON.stringify(image)}`);
  check(seen.status === 404, `Kartendateien: noch nirgends angehängt → ${seen.status}`);

  /* ---- Öffnen: alle Wege, je Person ---- */
  const pdf = await store(editor, 'offen.pdf', '%PDF-1.4 offen'), film = await store(editor, 'Film.mp4', Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(500)]));
  const hidden = await store(owner, `${SECRET.file}.pdf`, '%PDF-1.4 verborgen'), priv = await store(owner, `${SECRET.file}-2.pdf`, '%PDF-1.4 privat');
  for (const f of [pdf, hidden, priv]) {
    const r = await fetch(`${BASE}${url}/files/${f.id}/preview`, { method: 'PUT', body: PNG, headers: { 'X-Vibeboard': '1', 'Content-Type': 'text/plain', Cookie: owner.cookie } });
    check(r.status === 200, `Kartendateien: Vorschau → ${r.status}`);
  }
  const oc = await pollClient(owner, url), ec = await pollClient(editor, url);
  const send = (p, c, ...ops) => p.json('POST', `${url}/ops`, { clientId: c.client, ops });
  const lie = { name: 'falsch.html', mime: 'text/html', size: 1, at: 1 };
  const card = (el, x, ...files) => ({ op: 'upsert', el: { id: el, type: 'card', x, y: 50, w: 250, h: 150, title: el, z: 3, ...Object.fromEntries(files.map((f) => [`af_${f.id}`, lie])) } });
  await send(owner, oc, { op: 'upsert', el: { id: 'zu', type: 'frame', x: 5000, y: 0, w: 900, h: 600, title: 'Zu', concealed: true, z: 1 } });
  await send(owner, oc, card('offen', 0, pdf, image, film), card('geheim', 5050, hidden), { op: 'privateMode', action: 'start', active: true });
  await send(owner, oc, card('privat', 600, priv));
  const state = async (p) => (await pollClient(p, url)).hello.board.elements;
  const ownView = await state(owner);
  check(ownView.privat?.priv && ownView[`geheim`]?.[`af_${hidden.id}`], 'Kartendateien: Gegenprobe, privat und verborgen');
  check(ownView.offen[`af_${pdf.id}`].name === 'offen.pdf' && ownView.offen[`af_${pdf.id}`].mime === 'application/pdf', 'Kartendateien: Angaben kommen vom Browser');
  const routes = ['', '/info', '/view', '/pdf', '/preview'];
  for (const p of [viewer, commenter, editor, guest]) {
    const got = await Promise.all(routes.map(async (r) => (await get(p, pdf.id, r)).status));
    check(got.every((s) => s === 200) && (await get(p, film.id, '/media')).status === 200, `Kartendateien: ${p.name} öffnet Offenes nicht → ${got}`);
    for (const f of [hidden, priv]) for (const r of [...routes, '/media']) {
      const a = await get(p, f.id, r);
      check(a.status === 404, `Kartendateien: ${p.name} öffnet Fremdes ${r} → ${a.status}`);
    }
    check(!JSON.stringify(await state(p)).includes(hidden.id) && !leaks(JSON.stringify(await state(p))).length, `Kartendateien: ${p.name} erfährt von Verborgenem`);
  }
  for (const r of routes) for (const f of [hidden, priv]) check((await get(owner, f.id, r)).status === 200, `Kartendateien: Gegenprobe Besitzerin ${r}`);
  for (const p of [stranger, anon]) for (const r of [...routes, '/media']) check([401, 403].includes((await get(p, pdf.id, r)).status), `Kartendateien: ${p.name} öffnet ${r}`);
  const shown = await get(guest, image.id, '/view');
  check(shown.status === 200 && shown.body.equals(png) && shown.head.get('content-type') === 'image/png' && shown.head.get('x-content-type-options') === 'nosniff' && /sandbox/.test(shown.head.get('content-security-policy')) && /^attachment/.test(shown.head.get('content-disposition')), `Kartendateien: Bild ohne Begleitdaten und geschützt → ${shown.status} ${JSON.stringify([...shown.head])}`);

  /* ---- Fremde Kennungen verschaffen keinen Zugriff ---- */
  const { url: mine } = await ownBoard(editor, 'Eigenes');
  const mc = await pollClient(editor, mine);
  await editor.json('POST', `${mine}/ops`, { clientId: mc.client, ops: [card('k', 0, hidden, pdf)] });
  check(Object.keys((await pollClient(editor, mine)).hello.board.elements.k).every((k) => !k.startsWith('af_')) && (await get(editor, pdf.id, '', mine)).status === 404, 'Kartendateien: Datei eines anderen Boards');
  await send(editor, ec, card('versuch', 900, hidden, priv, pdf));
  const tried = (await state(owner)).versuch;
  check(tried && !tried[`af_${hidden.id}`] && !tried[`af_${priv.id}`] && (await get(editor, hidden.id)).status === 404, 'Kartendateien: Verborgenes selbst angehängt');
  for (const p of [viewer, commenter, guest]) {
    const c = await pollClient(p, url);
    await p.call('POST', `${url}/ops`, { clientId: c.client, ops: [{ op: 'patch', id: 'offen', set: {}, unset: [`af_${pdf.id}`] }] });
  }
  check((await state(owner)).offen[`af_${pdf.id}`], 'Kartendateien: ohne Recht entfernt');
  await send(owner, oc, { op: 'privateMode', action: 'reveal', active: false });

  /* ---- Kopien: nur, was die kopierende Person sieht ---- */
  const vid = (await owner.json('POST', `${url}/versions`, { label: 'Stand' })).id;
  await admin.json('PUT', '/api/admin/settings', { collab: { templateLinks: true } });
  const link = (await owner.json('POST', `${url}/template-links`, {})).path.split('#')[1];
  const copies = [['Duplikat', editor, await editor.json('POST', `${url}/duplicate`, {})], ['Version', editor, await editor.json('POST', `${url}/versions/${vid}/copy`, {})], ['Vorlagenlink', stranger, await stranger.json('POST', '/api/template-links/use', { token: link })]];
  for (const [how, p, { id: copy }] of copies) {
    const at = `/api/boards/${copy}`, els = (await pollClient(p, at)).hello.board.elements;
    check(Object.values(els).some((e) => e[`af_${image.id}`]) && (await get(p, image.id, '/view', at)).body.equals(png), `Kartendateien: ${how} verliert Anhänge`);
    check(!JSON.stringify(els).includes(hidden.id) && (await get(p, hidden.id, '', at)).status === 404, `Kartendateien: ${how} enthält Verborgenes`);
  }
  const all = (await owner.json('POST', `${url}/duplicate`, {})).id;
  check((await get(owner, hidden.id, '', `/api/boards/${all}`)).status === 200, 'Kartendateien: Gegenprobe, eigenes Duplikat ist vollständig');
  const own = await editor.json('POST', '/api/templates', { name: 'Mit Datei', elements: [{ id: 'k', type: 'card', x: 0, y: 0, w: 9, h: 9, title: 'x', [`af_${pdf.id}`]: { name: 'offen.pdf' } }] });
  check(!(await editor.call('GET', `/api/templates/${own.id || own.template?.id}`)).text.includes('af_'), 'Kartendateien: eigene Vorlage trägt Anhänge');
  const imported = await ownBoard(editor, 'Import', [{ id: 'k', type: 'card', x: 0, y: 0, w: 200, h: 99, title: 'x', [`af_${pdf.id}`]: { name: 'offen.pdf' } }]);
  check(!JSON.stringify((await pollClient(editor, imported.url)).hello.board.elements).includes('af_'), 'Kartendateien: Import trägt Anhänge');

  /* ---- Lösen, zurückholen, löschen ---- */
  await send(editor, ec, { op: 'patch', id: 'offen', set: {}, unset: [`af_${pdf.id}`] });
  await send(editor, ec, { op: 'delete', id: 'versuch' });
  check((await get(viewer, pdf.id)).status === 404 && (await get(editor, pdf.id)).status === 200, 'Kartendateien: entfernter Anhang bleibt offen');
  const vc = await pollClient(owner, url);
  await owner.json('POST', `${url}/ops`, { clientId: vc.client, ops: [{ op: 'patch', id: 'offen', set: { [`af_${pdf.id}`]: lie } }] });
  check((await get(viewer, pdf.id)).status === 200, 'Kartendateien: Rückgängig');
  check((await editor.call('DELETE', `${url}/files/${image.id}?elements=1`)).status === 409, 'Kartendateien: Datei einer Version von Bearbeitenden gelöscht');
  check((await owner.call('DELETE', `${url}/files/${image.id}?elements=1&force=1`)).status === 200, 'Kartendateien: Löschen');
  const left = (await state(owner)).offen;
  check(left && !left[`af_${image.id}`] && left[`af_${film.id}`], 'Kartendateien: Löschen nimmt die Karte mit');
  await owner.json('POST', `${url}/versions/${vid}/restore`, {});
  const back = (await state(owner)).offen;
  check(back && !back[`af_${image.id}`] && back[`af_${pdf.id}`], 'Kartendateien: Version verweist auf gelöschte Datei');
  // Gelöschte Karte: Die Datei bleibt, wiederhergestellt ist sie wieder da
  await send(owner, await pollClient(owner, url), { op: 'delete', id: 'offen' }, { op: 'delete', id: 'versuch' });
  const inTable = async (table, rest = '') => Number((await db.one(`SELECT count(*) AS n FROM ${table} WHERE board_id = $1 ${rest} AND data ? $2`, [id, `af_${pdf.id}`])).n);
  for (let i = 0; i < 100 && ((await inTable('elements')) || !(await inTable('deleted_elements', `AND id = 'offen'`))); i++) await new Promise((r) => setTimeout(r, 50));
  // „versuch“ zeigt die Datei auch: Übrig bleibt allein die Karte, um die es geht
  await db.query(`DELETE FROM deleted_elements WHERE board_id = $1 AND id <> 'offen'`, [id]);
  await db.query('DELETE FROM board_versions WHERE board_id = $1', [id]);
  await db.query(`UPDATE board_files SET loose_since = now() - interval '8 days' WHERE board_id = $1`, [id]);
  await require('../lib/files').cleanup();
  const again = await owner.call('POST', `${url}/deleted/offen/restore`, {});
  check(again.status === 200 && (await state(owner)).offen?.[`af_${pdf.id}`] && (await get(viewer, pdf.id)).status === 200, `Kartendateien: Karte aus dem Papierkorb → ${again.status}`);

  /* ---- Gelöst, zurückgeholt, verborgen, verborgen gelöscht: Der alte Vermerk für Rückgängig öffnet nichts mehr ---- */
  const late = await store(owner, 'spaeter-geheim.pdf', '%PDF-1.4 spaeter'), field = `af_${late.id}`, oc2 = await pollClient(owner, url), ec2 = await pollClient(editor, url);
  await send(owner, oc2, { op: 'upsert', el: { id: 'raum', type: 'frame', x: 7000, y: 0, w: 900, h: 600, title: 'Raum', z: 1 } }, card('kreis', 7050, late));
  await send(editor, ec2, { op: 'patch', id: 'kreis', set: {}, unset: [field] });
  check((await get(editor, late.id)).status === 200, 'Kartendateien: Gegenprobe, gelöst öffnet sie, wer sie löste');
  await send(editor, ec2, { op: 'patch', id: 'kreis', set: { [field]: lie } });
  await send(owner, oc2, { op: 'patch', id: 'raum', set: { concealed: true } });
  await send(owner, oc2, { op: 'delete', id: 'kreis' });
  await send(editor, ec2, card('diebin', 1500, late));
  const thief = (await state(editor)).diebin;
  check(thief && !thief[field] && (await Promise.all(routes.map(async (r) => (await get(editor, late.id, r)).status))).every((s) => s === 404), 'Kartendateien: verborgen Gelöschtes bleibt über einen alten Vermerk offen');

  /* ---- Anonymer Beitrag kopiert, Original gelöscht: Niemand erfährt über die Datei, von wem er war, auch nicht nach Speichern, Version und Neuladen ---- */
  {
    const secret = await store(editor, 'anonym.pdf', '%PDF-1.4 anonym'), named = await store(editor, 'benannt.pdf', '%PDF-1.4 benannt');
    const c1 = await pollClient(owner, url), c2 = await pollClient(editor, url);
    const list = async (p, at = url) => Object.fromEntries((await p.json('GET', `${at}/files`)).files.map((f) => [f.id, f.by]));
    const who = (l) => [secret, named].map((f) => l[f.id]), mine = (await list(editor))[named.id];
    await send(owner, c1, { op: 'privateMode', active: false });
    await send(editor, c2, card('mit-name', 9000, named));
    await send(owner, c1, { op: 'privateMode', active: true, anonymous: true });
    await send(editor, c2, card('anon-karte', 9300, secret), card('anon-benannt', 9900, named));
    check(mine && (await list(viewer))[named.id] === mine, 'Anonyme Datei: Ein privater Beitrag lässt den Namen an anderer Stelle verschwinden');
    await send(owner, c1, { op: 'privateMode', active: false });
    check(who(await list(viewer)).every((x) => x === null), 'Anonyme Datei: am Original');
    await send(owner, c1, card('kopie-karte', 9300, secret), { op: 'upsert', el: { id: 'kopie-kachel', type: 'file', x: 9600, y: 900, w: 200, h: 100, fileId: secret.id, name: 'x', z: 1 } });
    const vers = (await owner.json('POST', `${url}/versions`, { label: 'Mit beiden' })).id;
    await send(owner, c1, { op: 'delete', id: 'anon-karte' }, { op: 'delete', id: 'anon-benannt' });
    const now = await state(viewer);
    check(!now['anon-karte'] && now['kopie-karte'] && !now['kopie-karte'].anon && now['kopie-kachel'], 'Anonyme Datei: Aufbau');
    for (const p of [owner, viewer, guest]) check(who(await list(p)).every((x) => x === null), `Anonyme Datei: ${p.name} liest ${JSON.stringify(who(await list(p)))}`);
    check(who(await list(editor)).every((x) => x === mine), 'Anonyme Datei: Die eigene Person sieht ihren Namen');
    const marked = async () => Number((await db.one('SELECT count(*) AS n FROM board_files WHERE board_id = $1 AND anon AND id = ANY($2::text[])', [id, [secret.id, named.id]])).n);
    for (let i = 0; i < 100 && (await marked()) < 2; i++) await new Promise((r) => setTimeout(r, 50));
    check((await marked()) === 2, 'Anonyme Datei: nicht dauerhaft vermerkt');
    // Kopien nennen an jeder Datei die Person, der die Kopie gehört, also niemanden sonst
    const twins = [await owner.json('POST', `${url}/duplicate`, {}), await owner.json('POST', `${url}/versions/${vers}/copy`, {})].map((x) => `/api/boards/${x.id}`), me = (await list(owner, twins[0]))[secret.id];
    check(me && me !== mine && !(await Promise.all(twins.map((at) => list(owner, at)))).some((l) => Object.values(l).includes(mine)), 'Anonyme Datei: Eine Kopie des Boards nennt sie');
    // Zurück auf den Stand mit dem Original, dann auf einen ohne: Der Server lädt das Board dabei neu
    const without = (await owner.json('POST', `${url}/versions`, { label: 'Nur Kopien' })).id;
    await db.query('UPDATE board_files SET anon = false WHERE board_id = $1', [id]); // wie eine Version aus der Zeit davor
    for (const v of [vers, without]) await owner.json('POST', `${url}/versions/${v}/restore`, {});
    check(who(await list(viewer))[0] === null, `Anonyme Datei: nach dem Wiederherstellen ${JSON.stringify(who(await list(viewer)))}`);
    // Im anonymen privaten Modus nur hochgeladen, oder schon privat wieder gelöst oder gelöscht: Zu sehen war der Beitrag nie
    const d1 = await pollClient(owner, url), d2 = await pollClient(editor, url), before = await store(editor, 'vorher.pdf', '%PDF-1.4 vorher'), plain = await store(editor, 'ohne-modus.pdf', '%PDF-1.4 ohne');
    await send(owner, d1, { op: 'privateMode', active: true, anonymous: true });
    const only = await store(editor, 'nur-hochgeladen.pdf', '%PDF-1.4 nur');
    await send(editor, d2, card('nie-gesehen', 9000, before));
    await send(editor, d2, { op: 'delete', id: 'nie-gesehen' });
    // Der Modus endet, während die Datei noch unterwegs ist
    const slow = await new Promise((done, failed) => {
      const body = '%PDF-1.4 langsam', req = http.request(`${BASE}${url}/files`, { method: 'POST', headers: { 'X-Vibeboard': '1', 'Content-Type': 'application/octet-stream', 'Content-Length': body.length, 'X-File-Name': 'langsam.pdf', Cookie: editor.cookie } }, async (res) => {
        const parts = [];
        for await (const part of res) parts.push(part);
        done(JSON.parse(Buffer.concat(parts)));
      });
      req.on('error', failed);
      req.write(body.slice(0, 9));
      setTimeout(() => send(owner, d1, { op: 'privateMode', active: false }).then(() => req.end(body.slice(9)), failed), 500);
    });
    check(slow.id && (await db.one('SELECT anon FROM board_files WHERE board_id = $1 AND id = $2', [id, slow.id])).anon === true, 'Anonyme Datei: Der Modus endet während der Übertragung');
    const saved = async () => (await db.query('SELECT id FROM board_files WHERE board_id = $1 AND anon AND id = ANY($2::text[])', [id, [before.id, plain.id, only.id]])).rows.map((r) => r.id).sort().join();
    for (let i = 0; i < 100 && (await saved()).split(',').length < 2; i++) await new Promise((r) => setTimeout(r, 50));
    check((await saved()) === [before.id, only.id].sort().join(), 'Anonyme Datei: nie Gesehenes ist nicht dauerhaft vermerkt');
    await send(owner, d1, ...[before, only, plain].map((f, i) => ({ op: 'upsert', el: { id: `lose-${i}`, type: 'file', x: 9000 + i * 300, y: 1200, w: 200, h: 100, fileId: f.id, name: 'x', z: 1 } })));
    const names = async (p) => { const l = await list(p); return [before, only, plain].map((f) => l[f.id]); };
    check(JSON.stringify(await names(viewer)) === JSON.stringify([null, null, mine]), `Anonyme Datei: nie gesehen, ${JSON.stringify(await names(viewer))}`);
    check((await names(editor)).every((x) => x === mine), 'Anonyme Datei: Hochladende sehen ihren Namen');
    // Start, Beitrag und Ende in einem Paket: Hochgeladen war die Datei noch mit Namen
    const quick = await store(editor, 'in-einem.pdf', '%PDF-1.4 in einem');
    check((await list(editor))[quick.id] === mine, 'Anonyme Datei: in einem Paket, Gegenprobe');
    await send(editor, d2, { op: 'privateMode', active: true, anonymous: true }, card('in-einem', 9000, quick), { op: 'privateMode', active: false });
    check((await state(viewer))['in-einem']?.anon && (await list(viewer))[quick.id] === null, `Anonyme Datei: in einem Paket, ${JSON.stringify((await list(viewer))[quick.id])}`);
  }

  /* ---- Kontingent ---- */
  await admin.json('PUT', '/api/admin/settings', { collab: { storageMaxMb: 1, templateLinks: false } });
  const big = Buffer.concat([Buffer.from('%PDF-1.4 '), Buffer.alloc(700 * 1024, 120)]), { url: full } = await ownBoard(stranger, 'Voll');
  const two = [await upload(stranger, 'a.pdf', big, full), await upload(stranger, 'b.pdf', big, full)].map((r) => r.status);
  check(two.join() === '201,413', `Kartendateien: Kontingent → ${two}`);
  await admin.json('PUT', '/api/admin/settings', { collab: { storageMaxMb: 0 } });

  /* ---- Virenscan: Gescannt wird, was gespeichert wird ---- */
  const scans = [], clamd = net.createServer((s) => {
    const parts = [];
    s.on('error', () => {});
    s.on('data', (d) => {
      parts.push(d);
      const all = Buffer.concat(parts), body = [];
      let i = 'zINSTREAM\0'.length;
      while (i + 4 <= all.length) {
        const n = all.readUInt32BE(i);
        if (!n) {
          scans.push(Buffer.concat(body));
          return s.end(scans.at(-1).includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE') ? 'stream: Eicar-Test-Signature FOUND\0' : 'stream: OK\0');
        }
        body.push(all.subarray(i + 4, i + 4 + n));
        i += 4 + n;
      }
    });
  });
  await new Promise((r) => clamd.listen(0, '127.0.0.1', r));
  // Eigener Prozess: Die Adresse des Scanners steht beim Laden des Moduls fest
  const uid = String(people.ids.editor), test = `
    const files = require('./lib/files'), store = (name, b64) => files.store(${JSON.stringify(id)}, { id: ${JSON.stringify(uid)}, role: 'user' }, name, Buffer.from(b64, 'base64'), null).then((f) => f.id, (e) => e.status + ' ' + e.message);
    (async () => { const out = []; for (const [n, b] of JSON.parse(process.argv[1])) out.push(await store(n, b)); console.log(JSON.stringify(out)); process.exit(0); })();`;
  const noted = withNote(png, 'Ort'), eicar = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$' + 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
  const run = (port, list) => new Promise((ok, no) => execFile(process.execPath, ['-e', test, JSON.stringify(list.map(([n, b]) => [n, Buffer.from(b).toString('base64')]))],
    { cwd: path.join(__dirname, '..'), env: { ...process.env, CLAMAV_HOST: '127.0.0.1', CLAMAV_PORT: String(port), LOG_LEVEL: 'silent' } }, (e, out) => (e ? no(e) : ok(JSON.parse(out.trim().split('\n').at(-1))))));
  const files = async () => Number((await db.one('SELECT count(*) AS n FROM board_files WHERE board_id = $1', [id])).n), before = await files();
  const [clean, virus] = await run(clamd.address().port, [['Foto.png', noted], ['Virus.txt', eicar]]);
  check(/^[\w-]{8,}$/.test(clean) && scans.length === 2 && scans[0].equals(png), 'Kartendateien: gescannt wurde nicht die gespeicherte Fassung');
  check(/^422 .*Schadsoftware/.test(virus) && (await files()) === before + 1, `Kartendateien: Testvirus → ${virus}`);
  await new Promise((r) => clamd.close(r));
  const [down] = await run(9, [['Foto.png', png]]);
  check(/^422 /.test(down) && (await files()) === before + 1, `Kartendateien: Scanner nicht erreichbar → ${down}`);
}

module.exports = { cardFiles };
