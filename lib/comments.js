'use strict';
// Kommentare: Schreiben, Antworten, Erledigen, Zuweisen und Löschen laufen über eigene Operationen.
// So legt der Server Autorschaft und Zeitpunkt fest, erkennt @Erwähnungen und benachrichtigt Beteiligte.
// Erlaubt ab der Rolle „Kommentieren“ (auch für Gäste mit dieser Rolle).
const boards = require('./boards');
const activity = require('./activity');
const notify = require('./notify');
const externals = require('./externals');
const follows = require('./comment-follows');
const images = require('./comment-images');
const { validId, cleanAnchor, MAX_REACTORS } = require('./sanitize');
const ConcealOps = require('../public/js/conceal-ops.js');
const auth = require('./auth');
const { REACTIONS } = require('./retro');
const log = require('./log').child('comments');

// Folgende benachrichtigen, je schreibender Person ein Beitrag nach dem anderen
const bells = require('./outbox').outbox('comments', { running: 3, each: 1, perKey: 500 });

const MAX_TEXT = require('../public/js/element-limits.js').MAX.comment;
const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

function fail(message, status = 400) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// „@Alle“ zählt nur, wenn es im Eingabefeld ausgewählt wurde und noch im Text steht. Sprachen: siehe ALL_NAMES in public/js/ui.js
const ALL_RE = /@(alle|all|todos|tous)(?![\p{L}\p{N}])/iu;
const ALL_PER_USER = 5; // je Stunde
const ALL_PER_BOARD = 10;

// Darf dieser Beitrag alle erwähnen? Ein Klick erreicht hier viele: nur mit Bearbeitungsrecht und Konto, während einer Moderation mit
// reservierten Werkzeugen nur für sie, und je Person und Board nur wenige Male pro Stunde. Sonst bleibt der Beitrag, und nur der Hinweis fehlt.
function mayTellAll(b, user, role, hint) {
  if (user.role === 'guest' || !boards.canEdit(role)) return hint('Alle erwähnen kann nur, wer das Board bearbeiten darf.');
  if (boards.toolsReserved(b, String(user.id), role)) return hint('Alle erwähnen ist während der Moderation den Moderierenden vorbehalten.');
  try {
    auth.rateLimit('mention-all:' + user.id, ALL_PER_USER, 60 * 60000);
    auth.rateLimit('mention-all-board:' + b.id, ALL_PER_BOARD, 60 * 60000);
    return true;
  } catch (e) {
    if (!e.status) throw e;
    return hint('„@Alle“ geht nur einige Male pro Stunde. Der Kommentar ist gespeichert, aber nicht alle wurden benachrichtigt.');
  }
}

// user: Benutzerzeile, client: Verbindung (Rolle), origin: Basisadresse für E-Mail-Links (oder null), hint: meldet der Person etwas, das den Beitrag nicht verhindert
async function apply(b, op, { user, client, origin, hint = () => {} }) {
  if (!boards.canComment(client.role)) throw fail('Du darfst auf diesem Board nicht kommentieren.', 403);
  boards.assertWritable(b);
  boards.assertNamed(b);
  const uid = String(user.id);
  const name = client.user.name;
  const actor = { userId: uid, name, color: user.color };
  const id = op.id;
  if (!validId(id)) throw fail('Ungültiger Kommentar.');
  // Beiträge: Schreiben und eigene löschen. Erledigen und Zuweisen änderten, was anderen gehört
  if (boards.isContributor(client.role) && ['resolve', 'task', 'label', 'decide'].includes(op.action)) throw fail('Als Gast kannst du nur eigene Notizen ändern.', 403);
  // Verborgenes kennen Teilnehmende nicht: Alles verhält sich, als gäbe es das Element nicht. Nur neu anlegen lässt sich unter dieser Kennung nichts.
  const unseen = boards.unknownTo(b, uid, client.role).has(id);
  const prev = unseen ? undefined : b.elements.get(id);
  if (prev && prev.type !== 'comment') throw fail('Ungültiger Kommentar.');
  // Unter einer gelöschten Kennung hängen noch Verbinder und Prüfungen: Neu anlegen ohne Bearbeitungsrecht nur unter eigener (siehe boards.ownId)
  if (!prev && op.action === 'add' && !boards.canEdit(client.role) && !boards.ownId(b.id, uid, id)) throw fail('Ungültiger Kommentar.');
  // Von der Moderation gesperrte Kommentare ändern nur Moderierende
  const fac = boards.isFacilitator(b, uid, client.role);
  if (prev && prev.modLock && !fac) throw fail('Dieser Kommentar ist von der Moderation gesperrt.', 403);
  if (unseen && op.action === 'add') throw fail('Kommentar nicht gefunden.', 404);
  if (!fac && !prev && ConcealOps.inConcealedArea({ type: 'comment', x: num(op.x), y: num(op.y) }, b.elements)) throw fail('Dieser Bereich ist verborgen.', 403);
  const concealed = () => boards.concealedOf(b).has(id);
  const MAX_THREAD = 500, MAX_THREAD_CHARS = 300000; // Der ganze Verlauf geht bei jedem Öffnen des Boards an alle
  // Label aus der Liste des Besitzers. Unbekanntes (inzwischen gelöscht) zählt als keines.
  const labelOf = (v) => (typeof v === 'string' && (b.session.commentLabels || []).some((l) => l.id === v) ? v : null);
  // Ein Beitrag des Threads wird durch change(m) ersetzt; null: nichts zu tun
  const editMessage = (msgId, change) => {
    if (!prev) throw fail('Kommentar nicht gefunden.', 404);
    const m = validId(msgId) && (prev.thread || []).find((x) => x.id === msgId);
    if (!m) throw fail('Beitrag nicht gefunden.', 404);
    const next = change(m);
    if (!next) return prev;
    const el = { ...prev, thread: prev.thread.map((x) => (x === m ? next : x)) };
    publish(el);
    return el;
  };
  const publish = (el) => {
    // Rechte während des Wartens entzogen (siehe hold in lib/boards.js)
    if (client.ended) throw Object.assign(fail('Keine aktive Verbindung zum Board.', 409), { code: 'not_connected' });
    boards.assertNamed(b);
    // Archiviert oder neu geladen, während oben auf die Datenbank gewartet wurde: Auf einem verworfenen Stand ginge der Beitrag verloren
    boards.assertWritable(b);
    if (boards.cache.get(b.id) !== b) throw fail('Board wird gerade wiederhergestellt.', 409);
    const base = b.elements.get(el.id); // hatten alle schon: Hinaus geht nur, was sich am Kommentar änderte
    b.elements.set(el.id, el);
    b.dirty.add(el.id);
    b.deleted.delete(el.id);
    boards.schedule(b);
    // an alle, auch an den Absender: der Server hat Autor, Zeitpunkt und Nachrichten-ID ergänzt
    // (je Person geprüft, damit Kommentare in verborgenen Bereichen nur Moderierende erreichen)
    boards.broadcastOps(b, [{ op: 'upsert', el, ...(base ? { base } : {}) }], null);
  };

  // Kennung des Beitrags aus der des Browsers: Schickt er ihn noch einmal, weil die Antwort ausblieb, entsteht kein zweiter. Gebildet auf dem Server
  // zusammen mit der Person, damit niemand die Beiträge anderer erkennt oder besetzt.
  const msgId = validId(op.key) ? boards.seal('comment', b.id, uid, id, op.key) : null;
  const posted = () => (msgId ? (b.elements.get(id)?.thread || []).some((m) => m.id === msgId) : false);

  const add = async (voice) => {
    const full = String(op.text || '').trim();
    // Nur Fenster, die Abgelehntes ins Feld zurücklegen (whole), bekommen eine Ablehnung: Ältere verlören den ganzen Text statt nur sein Ende
    if (full.length > MAX_TEXT && op.whole === true) throw fail('Ein Beitrag darf höchstens 5.000 Zeichen lang sein.', 413);
    const text = full.slice(0, MAX_TEXT);
    const pictures = await images.forMessage(b.id, user, op.images);
    if (!text && !pictures.length && !voice) throw fail('Der Kommentar ist leer.');
    const people = await notify.boardPeople(b.id);
    // Ausgewählte zuerst: Sie stehen vorn in der Menge
    const named = notify.mentionedIds(text, await externals.visibleOn(b.id, uid, people), Array.isArray(op.mentions) ? op.mentions.slice(0, 50) : []);
    const mentioned = new Set([...named].slice(0, notify.MAX_MENTIONS));
    // Erwähnte Personen am Beitrag merken (für die Hervorhebung, auch bei gleichen Namen)
    const mentions = [...mentioned].map((id) => ({ id, name: people.find((p) => p.id === id).displayName }));
    // „@Alle“ erreicht auch Personen, die für die schreibende nicht in Listen stehen. Die Antwort nennt darum weder Namen noch Zahl.
    const all = Array.isArray(op.mentions) && op.mentions.slice(0, 50).includes('all') && ALL_RE.test(text);
    const msg = { id: msgId || boards.newId(), uid, author: name, color: user.color, text, ts: Date.now(), ...(mentions.length ? { mentions } : {}), ...(pictures.length ? { images: pictures } : {}), ...(voice ? { voice } : {}) };
    let el;
    // Nach dem Warten auf die Personenliste den aktuellen Stand nehmen (gleichzeitige Antworten anderer)
    const cur = b.elements.get(id);
    if (cur && cur.type !== 'comment') throw fail('Ungültiger Kommentar.');
    if (posted()) return cur;
    if (cur && ((cur.thread || []).length >= MAX_THREAD || (cur.thread || []).reduce((n, m) => n + String(m.text || '').length, text.length) > MAX_THREAD_CHARS)) throw fail('Dieser Kommentar-Thread ist voll. Bitte beginne einen neuen Kommentar.');
    if (cur) {
      el = { ...cur, thread: [...(cur.thread || []), msg] };
    } else {
      // Während des Wartens gelöscht: Dann gelten dieselben Regeln wie für einen neuen Kommentar
      if (prev && !boards.canEdit(client.role) && !boards.ownId(b.id, uid, id)) throw fail('Ungültiger Kommentar.');
      if (prev && !fac && ConcealOps.inConcealedArea({ type: 'comment', x: num(op.x), y: num(op.y) }, b.elements)) throw fail('Kommentar nicht gefunden.', 404);
      let z = 0;
      for (const e of b.elements.values()) z = Math.max(z, num(e.z));
      const anchor = cleanAnchor(op.anchor);
      el = { id, type: 'comment', x: num(op.x), y: num(op.y), z: z + 1, ...(anchor ? { anchor } : {}), ...(boards.canResolve(client.role) && labelOf(op.labelId) ? { labelId: op.labelId } : {}), thread: [msg], resolved: false, color: user.color, author: name };
    }
    // Erst hier: Ein gescheiterter Beitrag verbraucht nichts vom Kontingent. In verborgenen Bereichen erfährt ohnehin niemand etwas.
    if (text.length < full.length) hint('Ein Beitrag darf höchstens 5.000 Zeichen lang sein. Der Kommentar wurde gekürzt gespeichert.');
    const tellAll = all && !boards.concealedOf(b).has(id) && mayTellAll(b, user, client.role, hint) === true;
    if (tellAll) msg.all = true;
    publish(el);
    activity.record(b.id, actor, 'commented', el, { label: concealed() ? '' : activity.messageLabel(msg).replace(/\s+/g, ' ').slice(0, 80) });
    // Kommentare in verborgenen Bereichen lösen keine Benachrichtigungen aus (sie enthalten den Text)
    if (concealed()) return el;
    if (named.size > mentioned.size) hint('In einem Beitrag werden höchstens 50 Erwähnte benachrichtigt. Der Kommentar ist gespeichert.');
    const spent = notify.mentionsSpent(uid, mentioned.size);
    if (spent) hint('Du hast in der letzten Stunde sehr viele Personen erwähnt. Der Kommentar ist gespeichert, aber die Erwähnten wurden nicht benachrichtigt.');
    // Benachrichtigen: Erwähnte und alle, die dem Thread folgen – von sich aus, wer darin geschrieben hat oder zuständig ist
    const earlier = new Set((cur ? cur.thread || [] : []).map((m) => m.uid).filter(Boolean));
    if (cur && cur.task) earlier.add(cur.task.assigneeId);
    const base = { boardId: b.id, boardName: b.name, actor: user, elementId: id, excerpt: activity.messageLabel(msg), origin };
    // Der Beitrag ist schon veröffentlicht – ein Fehler beim Benachrichtigen darf ihn nicht als gescheitert melden
    // (der Client würde sonst erneut senden und einen doppelten Beitrag erzeugen)
    if (!spent) await notifySafely({ ...base, kind: 'mention', userIds: mentioned });
    // Ohne Warten: Je mehr Personen folgen, desto länger bliebe sonst die Bestätigung aus, und ein Verbindungsabbruch ergäbe einen doppelten Beitrag
    bells.put(uid, () => follows.recipients(b.id, id, earlier).catch((err) => {
      log.error('Folgende eines Threads nicht lesbar', { boardId: b.id, err });
      return earlier;
    }).then((others) => {
      for (const x of mentioned) others.delete(x);
      return notifySafely({ ...base, kind: cur ? 'reply' : 'comment', userIds: others }).then(() => {
        // Wer schon eine Meldung zu diesem Beitrag hat, bekommt keine zweite. Nur in die Glocke: siehe quiet in lib/notify.js
        if (!tellAll) return null;
        return notifySafely({ ...base, kind: 'mention_all', quiet: true, userIds: people.filter((p) => !p.guest && !mentioned.has(p.id) && !others.has(p.id)).map((p) => p.id) });
      });
    }));
    return el;
  };

  switch (op.action) {
    case 'add': {
      if (posted()) return prev;
      const voice = await images.voiceForMessage(b.id, user, op.voice);
      try {
        return await add(voice);
      } catch (e) {
        // Kein Beitrag, also ist die Aufnahme noch nicht verbraucht. Steht sie schon in einem, bleibt sie dort.
        if (voice && !(b.elements.get(id)?.thread || []).some((m) => m.voice?.id === voice.id)) await images.releaseVoice(b.id, user, voice.id);
        throw e;
      }
    }
    case 'resolve': {
      if (!prev) throw fail('Kommentar nicht gefunden.', 404);
      const el = { ...prev, resolved: !!op.resolved };
      publish(el);
      activity.record(b.id, actor, el.resolved ? 'resolved' : 'reopened', el, concealed() ? { label: '' } : {});
      return el;
    }
    case 'task': {
      if (!prev) throw fail('Kommentar nicht gefunden.', 404);
      let task;
      if (op.assigneeId) {
        const people = await notify.boardPeopleFor(b.id, uid);
        const p = people.find((x) => x.id === String(op.assigneeId));
        if (!p) throw fail('Diese Person hat keinen Zugriff auf das Board.');
        // Zuständig sein kann nur, wer den Kommentar auch erledigen darf
        const target = await require('./db').one('SELECT * FROM users WHERE id = $1', [p.id]);
        const { role } = await boards.access(b.id, target);
        if (!boards.canComment(role)) throw fail(`${p.displayName} darf auf diesem Board nur ansehen und kann daher nicht zuständig sein.`);
        if (!boards.canResolve(role)) throw fail(`${p.displayName} darf Kommentare auf diesem Board nicht erledigen und kann daher nicht zuständig sein.`);
        task = { assigneeId: p.id, assignee: p.displayName, due: isDate(op.due) ? op.due : '', by: name };
      }
      // Während der Prüfungen oben kann sich der Kommentar geändert haben (Antwort, Erledigt, Löschen) – aktuellen Stand nehmen
      const cur = b.elements.get(id);
      if (!cur || cur.type !== 'comment') throw fail('Kommentar nicht gefunden.', 404);
      const el = { ...cur };
      if (task) el.task = task;
      else delete el.task;
      publish(el);
      activity.record(b.id, actor, 'assigned', el, { label: concealed() ? '' : task ? `${task.assignee}: ${activity.labelOf(el)}` : activity.labelOf(el) });
      if (concealed()) return el;
      const changedPerson = task && (!cur.task || cur.task.assigneeId !== task.assigneeId);
      if (changedPerson) {
        const first = (el.thread || [])[0];
        await notifySafely({ boardId: b.id, boardName: b.name, kind: 'task', actor: user, elementId: id, excerpt: activity.messageLabel(first), userIds: [task.assigneeId], origin });
      }
      return el;
    }
    // Reaktion auf einen Beitrag. Sie steht am Beitrag mit Namen und löst keine Benachrichtigung aus.
    case 'react': {
      if (!REACTIONS.includes(op.emoji)) throw fail('Unbekannte Reaktion.');
      return editMessage(op.msg, (m) => {
        const on = op.on !== false, who = m.reactions?.[op.emoji] || {};
        if (on === Object.hasOwn(who, uid) || (on && Object.keys(who).length >= MAX_REACTORS)) return null;
        const { [uid]: mine, ...others } = who;
        const { [op.emoji]: was, ...rest } = m.reactions || {};
        const now = on ? { ...others, [uid]: String(name).slice(0, 60) } : others;
        // Neue ans Ende, bestehende an ihrer Stelle
        const reactions = !Object.keys(now).length ? rest : was ? { ...m.reactions, [op.emoji]: now } : { ...rest, [op.emoji]: now };
        const { reactions: old, ...bare } = m;
        return Object.keys(reactions).length ? { ...bare, reactions } : bare;
      });
    }
    // Ein Beitrag hält eine Entscheidung fest: Er bleibt im eingeklappten Thread sichtbar
    case 'decide':
      return editMessage(op.msg, (m) => {
        const on = op.on !== false;
        if (on === !!m.decision) return null;
        const { decision, ...bare } = m;
        return on ? { ...bare, decision: { by: name, ts: Date.now() } } : bare;
      });
    case 'label': {
      if (!prev) throw fail('Kommentar nicht gefunden.', 404);
      const { labelId, ...rest } = prev;
      const next = labelOf(op.labelId);
      if (op.labelId && !next) throw fail('Dieses Label gibt es nicht mehr.', 409);
      if ((labelId || null) === next) return prev;
      const el = next ? { ...rest, labelId: next } : rest;
      publish(el);
      return el;
    }
    case 'delete': {
      if (!prev) return null;
      // Bearbeitende dürfen jeden Kommentar löschen, sonst nur eigene Threads ohne Antworten anderer
      const own = (prev.thread || []).every((m) => m.uid === uid);
      const m = b.session.moderation;
      const editLocked = !!(m && m.active && m.editLock) && !boards.isFacilitator(b, uid, client.role);
      if (editLocked) throw fail('Die Moderation hat das Bearbeiten gesperrt.', 403);
      if (!own && !boards.canEdit(client.role)) throw fail('Du kannst nur eigene Kommentare löschen.', 403);
      // Gleiches Löschen wie über die Leinwand (Rückgängig möglich, Stimmen werden entfernt)
      boards.applyOps(b, [{ op: 'delete', id }], { ...client, role: 'owner' });
      return null;
    }
    default:
      throw fail('Unbekannte Kommentar-Aktion.');
  }
}

async function notifySafely(args) {
  try {
    await notify.create(args);
  } catch (err) {
    log.error('Benachrichtigung konnte nicht angelegt werden', { boardId: args.boardId, kind: args.kind, err });
  }
}

module.exports = { apply };
