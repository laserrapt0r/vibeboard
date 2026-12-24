'use strict';
// Kamerabild und Kürzen von Rundgängen (lib/webm.js, lib/recordings.js), aufgerufen von test-packages.js. sample baut Aufnahmen, wie Browser sie schreiben;
// Bild und Ton tragen ihre Zeit als Text, daran ist zu sehen, was eine gekürzte Datei noch enthält.
const assert = require('assert');
const webm = require('../lib/webm');
const recordings = require('../lib/recordings');
const soundOnly = require('../lib/sound-only');
const sideProcess = require('../lib/side-process');
const { turns } = require('../lib/gate');

const id = (n) => Buffer.from(n.toString(16).padStart(n > 0xffffff ? 8 : n > 0xffff ? 6 : n > 0xff ? 4 : 2, '0'), 'hex');
const el = (n, ...parts) => {
  const body = Buffer.concat(parts), size = Buffer.alloc(4);
  size.writeUInt32BE(0x10000000 | body.length);
  return Buffer.concat([id(n), size, body]);
};
const open = (n, ...parts) => Buffer.concat([id(n), Buffer.from('01ffffffffffffff', 'hex'), ...parts]); // ohne Länge, wie beim Aufnehmen
const num = (n, v) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(v);
  return el(n, b);
};
const str = (n, s) => el(n, Buffer.from(s, 'latin1'));
const block = (n, no, rel, key, data) => {
  const head = Buffer.alloc(4);
  head[0] = 0x80 | no;
  head.writeInt16BE(rel, 1);
  head[3] = key ? 0x80 : 0;
  return el(n, head, data);
};
const frame = (t, key, pad) => Buffer.concat([Buffer.from([key ? 0x10 : 0x11, 0, 0]), Buffer.from(`<BILD-${t}>`), Buffer.alloc(pad)]);

/** Aufnahme von ms Millisekunden: Ton alle 20, Bild alle 50, ein vollständiges Bild alle keyEvery. pad: zusätzliche Bytes je Bild */
function sample(ms, { audio = true, video = true, keyEvery = 2000, codec = 'V_VP8', sound = 'A_OPUS', known = false, group = false, tag = '', pad = 0 } = {}) {
  const tracks = el(0x1654ae6b,
    ...(audio ? [el(0xae, num(0xd7, 1), num(0x73c5, 11), num(0x83, 2), str(0x86, sound), str(0x63a2, 'OpusHead-Probe'), el(0xe1, num(0x9f, 1)))] : []),
    ...(video ? [el(0xae, num(0xd7, 2), num(0x73c5, 12), num(0x83, 1), str(0x86, codec), str(0x536e, 'Kamera von GEHEIM'), el(0xe0, num(0xb0, 480), num(0xba, 360)))] : []));
  const clusters = [];
  for (let c = 0; c < ms; c += 1000) {
    const parts = [num(0xe7, c)];
    for (let t = c; t < Math.min(ms, c + 1000); t += 10) {
      if (audio && t % 20 === 0) parts.push(block(0xa3, 1, t - c, true, Buffer.from(`<TON-${t}>`)));
      if (video && t % 50 === 0) parts.push(group && t % keyEvery ? el(0xa0, block(0xa1, 2, t - c, false, frame(t, false, pad)), num(0xfb, 1)) : block(0xa3, 2, t - c, t % keyEvery === 0, frame(t, t % keyEvery === 0, pad)));
    }
    clusters.push((known ? el : open)(0x1f43b675, ...parts));
  }
  return Buffer.concat([el(0x1a45dfa3, str(0x4282, 'webm')), open(0x18538067, el(0x1549a966, num(0x2ad7b1, 1000000), str(0x5741, 'GEHEIM')), tracks, ...clusters, ...(tag ? [str(0x1254c367, tag)] : []))]);
}
const times = (b, what) => [...b.toString('latin1').matchAll(new RegExp(`<${what}-(\\d+)>`, 'g'))].map((m) => Number(m[1]));
const read = (b, o) => webm.read(b, { ms: 60000, ...o });
const packets = ({ packets: p }) => Array.from({ length: p.n }, (_, i) => ({ t: p.t[i], video: !!(p.kind[i] & webm.VIDEO), key: !!(p.kind[i] & webm.KEY) }));
// n gültige Pakete zu einem Byte, gleichmäßig über ms: no 1 Ton, 2 vollständige Bilder
function dense(n, no, ms) {
  const per = Math.ceil(n / (ms / 1000)), parts = [];
  for (let c = 0, left = n; left > 0; c += 1000, left -= per) {
    const b = Buffer.alloc(Math.min(per, left) * 7);
    for (let i = 0; i * 7 < b.length; i++) {
      b.set([0xa3, 0x85, 0x80 | no, 0, 0, 0x80, 0x10], i * 7);
      b.writeInt16BE(Math.floor(i * 1000 / per), i * 7 + 3);
    }
    parts.push(el(0x1f43b675, num(0xe7, c), b));
  }
  const track = no === 1 ? el(0xae, num(0xd7, 1), num(0x83, 2), str(0x86, 'A_OPUS')) : el(0xae, num(0xd7, 2), num(0x83, 1), str(0x86, 'V_VP8'));
  return Buffer.concat([el(0x1a45dfa3, str(0x4282, 'webm')), open(0x18538067, el(0x1654ae6b, track), ...parts)]);
}
// Ein Paket als gebündelt kennzeichnen: gültig, aber von Browsern nie so geschrieben
function laced(b, mark) {
  const out = Buffer.from(b);
  out[out.indexOf(Buffer.from(mark)) - 1] |= 2;
  return out;
}
/** Ogg-Datei aus Seiten mit richtiger Prüfsumme, die erste beginnt den Strom */
function ogg(...bodies) {
  return Buffer.concat(bodies.map((x, i) => {
    const body = Buffer.from(x, 'latin1'), head = Buffer.alloc(28);
    head.write('OggS');
    head[5] = i ? 0 : 2;
    head.writeUInt32LE(7, 14);
    head.writeUInt32LE(i, 18);
    head[26] = 1;
    head[27] = body.length;
    const page = Buffer.concat([head, body]);
    let crc = 0;
    for (const v of page) {
      crc ^= v << 24;
      for (let k = 0; k < 8; k++) crc = crc & 0x80000000 ? (crc << 1) ^ 0x04c11db7 : crc << 1;
    }
    page.writeUInt32LE(crc >>> 0, 22);
    return page;
  }));
}
const box = (name, ...parts) => {
  const body = Buffer.concat(parts), head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8);
  head.write(name, 4);
  return Buffer.concat([head, body]);
};
/** MP4 mit einer Spur je Art: 'soun', 'vide' */
const mp4 = (...kinds) => Buffer.concat([box('ftyp', Buffer.from('iso5')), box('moov', box('mvhd', Buffer.alloc(20)), ...kinds.map((k) => box('trak', box('tkhd', Buffer.alloc(8)), box('mdia', box('mdhd', Buffer.alloc(8)), box('hdlr', Buffer.alloc(8), Buffer.from(k), Buffer.alloc(13)), box('minf'))))), box('moof', Buffer.alloc(8)), box('mdat', Buffer.from('ton'))]);
const wrong = (b) => assert.throws(() => read(b), webm.WebmError);

async function run() {
  // Neu verpacken: alles da, nichts Fremdes, wieder lesbar
  for (const o of [{}, { known: true }, { group: true }, { audio: false }, { video: false }]) {
    const raw = sample(6000, { ...o, tag: 'GEHEIM' }), out = webm.cut(read(raw), { to: 6000, whole: true });
    for (const what of ['TON', 'BILD']) assert.deepStrictEqual(times(out.data, what), times(raw, what));
    assert.ok(!out.data.includes('GEHEIM') && recordings.audioType(out.data) === 'audio/webm');
    assert.deepStrictEqual([out.audio, out.video], [o.audio !== false, o.video !== false]);
    const again = read(out.data);
    const order = (f) => ['audio', 'video'].map((k) => packets(f).filter((p) => p.video === (k === 'video')).map((p) => [p.t, p.key]));
    assert.deepStrictEqual(order(again), order(read(raw)));
    // Sprungmarken zeigen auf Abschnitte
    const seg = out.data.indexOf(id(0x18538067)) + 12, marks = [];
    for (let at = out.data.indexOf(id(0x1c53bb6b)); (at = out.data.indexOf(Buffer.from('f10100000000000006', 'hex'), at + 1)) > 0;) marks.push(seg + out.data.readUIntBE(at + 9, 6));
    assert.ok(marks.length && marks.every((m) => out.data.readUInt32BE(m) === 0x1f43b675), 'Sprungmarken');
  }

  // Kürzen: Außerhalb bleibt nichts, das Bild beginnt mit einem vollständigen nach dem Anfang
  const file = read(sample(10000)), part = webm.cut(file, { from: 3010, to: 7005 });
  const sound = times(part.data, 'TON'), pictures = times(part.data, 'BILD');
  assert.deepStrictEqual([sound[0], sound.at(-1), Math.min(...pictures), Math.max(...pictures), part.cameraAt], [3020, 6980, 4000, 7000, 990]);
  const all = packets(read(part.data)), first = all.filter((p) => p.video);
  assert.ok(first[0].key && first[0].t === 0 && first[1].t === 4050 - 3010 && all.find((p) => !p.video).t === 10);
  // Noch einmal gekürzt, und nur das Ende
  const twice = webm.cut(read(part.data), { from: 1000, to: 2500 });
  assert.ok(Math.min(...times(twice.data, 'TON')) >= 4010 && Math.max(...times(twice.data, 'TON')) < 5510 && times(twice.data, 'BILD').length === 0 && !twice.video, 'ohne vollständiges Bild kein Bild');
  assert.deepStrictEqual(times(webm.cut(file, { to: 40 }).data, 'TON'), [0, 20]);
  assert.strictEqual(webm.cut(read(sample(3000, { audio: false })), { from: 2100, to: 2900 }), null);
  assert.strictEqual(times(webm.cut(read(sample(3000, { video: false })), { from: 1000, to: 3000, whole: true }).data, 'TON').at(-1), 2980);

  // Falsches und Feindliches
  wrong(Buffer.alloc(0));
  wrong(Buffer.from('OggS und mehr'));
  wrong(sample(2000, { codec: 'V_VP9' }));
  const good = sample(2000);
  for (const n of [5, 40, 90, 200, good.length - 3]) wrong(good.subarray(0, n));
  for (let i = 0; i < 400; i++) {
    const b = Buffer.from(good);
    b[(i * 37) % 700] = (i * 91) & 255;
    try {
      webm.cut(read(b), { from: 100, to: 1500 });
    } catch (e) {
      assert.ok(e instanceof webm.WebmError, `Byte ${(i * 37) % 700}: ${e.stack}`);
    }
  }
  const started = Date.now();
  wrong(Buffer.concat([el(0x1a45dfa3), open(0x18538067, Buffer.alloc(20 * 1024 * 1024, Buffer.from('ec80', 'hex')))]));
  wrong(Buffer.concat([el(0x1a45dfa3), open(0x18538067, open(0x1f43b675, Buffer.alloc(20 * 1024 * 1024, Buffer.from('ec80', 'hex'))))]));
  assert.ok(Date.now() - started < 5000, `zu viele Elemente: ${Date.now() - started} ms`);
  // Dreißig Minuten gehen durch
  const long = sample(30 * 60000), t0 = Date.now(), whole = webm.cut(webm.read(long, { ms: 30 * 60000 }), { from: 60000, to: 29 * 60000 });
  assert.ok(whole.audio && whole.video && Date.now() - t0 < 5000, `dreißig Minuten: ${Date.now() - t0} ms`);

  // Zeitspur: Ansicht und Zeiger vom Anfang des Schnitts gelten weiter, davor und danach ist nichts übrig
  const track = [{ t: 0, k: 'v', x: 1, y: 1, w: 9, h: 9 }, { t: 100, k: 'c', x: 5, y: 5 }, { t: 900, k: 'v', x: 2, y: 2, w: 9, h: 9 }, { t: 950, k: 'l', x: 6, y: 6 }, { t: 1500, k: 'h' }, { t: 2500, k: 'c', x: 7, y: 7 }];
  assert.deepStrictEqual(recordings.cutTrack(track, 1000, 2000), [{ t: 0, k: 'v', x: 2, y: 2, w: 9, h: 9 }, { t: 0, k: 'c', x: 6, y: 6 }, { t: 500, k: 'h' }]);
  assert.deepStrictEqual(recordings.cutTrack(track, 1600, 2600), [{ t: 0, k: 'v', x: 2, y: 2, w: 9, h: 9 }, { t: 900, k: 'c', x: 7, y: 7 }]);

  // Anfrage mit Kamerabild
  const pack = (o, rest = 'bild') => {
    const j = Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)), n = Buffer.alloc(4);
    n.writeUInt32BE(j.length);
    return Buffer.concat([n, j, Buffer.from(rest)]);
  };
  assert.deepStrictEqual(recordings.unpack(pack({ title: 'ä' })), { body: { title: 'ä' }, camera: Buffer.from('bild') });
  for (const b of [Buffer.alloc(0), Buffer.from('ffffffff00', 'hex'), pack({}, ''), pack('kein json'), pack('null'), pack('3')]) assert.throws(() => recordings.unpack(b), { status: 400 });
  assert.deepStrictEqual(recordings.contents(null), { hasAudio: false, hasCamera: false, canCut: true });
  assert.deepStrictEqual(recordings.contents('video/webm; codecs="vp8"'), { hasAudio: false, hasCamera: true, canCut: true });
  assert.deepStrictEqual(recordings.contents('audio/ogg'), { hasAudio: true, hasCamera: false, canCut: false });
  assert.ok(!recordings.cameraOn({ recordings: true }) && !recordings.cameraOn({ recordings: false, recordingCamera: true }));
  await strict();
  await ownProcess();
  await load();
  console.log('✓ Kamerabild und Kürzen: neu verpackt, wirklich entfernt, Beschädigtes und Feindliches abgelehnt');
}

// Auf dem Weg für Ton kommt nur an, was sicher kein Bild enthält
async function strict() {
  const sound = sample(3000, { video: false }), heard = (b) => read(b, { soundOnly: true });
  assert.strictEqual(heard(sound).odd, null);
  // Ungewohnt gepackter Ton bleibt erlaubt, neu verpacken geht nicht
  for (const b of [laced(sound, '<TON-0>'), sample(3000, { video: false, sound: 'A_VORBIS' })]) {
    assert.ok(heard(b).odd);
    wrong(b);
    assert.throws(() => webm.cut(heard(b), { to: 3000 }), webm.WebmError);
  }
  const film = sample(3000), at = sound.indexOf(id(0x1f43b675));
  const bad = [film, sample(3000, { codec: 'V_VP9' }), sample(3000, { audio: false }), laced(film, '\x10\0\0<BILD-0>'), sample(3000, { audio: false, codec: 'V_VP9' }),
    Buffer.concat([sound, film]), sound.subarray(0, sound.length - 3), Buffer.concat([sound, Buffer.from('mehr')]),
    ...[el(0x1941a469, Buffer.from('Anhang')), el(0x4444, Buffer.from('?')), el(0x1654ae6b, el(0xae, num(0xd7, 5), num(0x83, 1), str(0x86, 'V_VP9'))), el(0x1654ae6b, el(0xae, num(0xd7, 5), num(0x83, 2), num(0x83, 1), str(0x86, 'A_OPUS')))]
      .map((x) => Buffer.concat([sound.subarray(0, at), x, sound.subarray(at)]))];
  bad.forEach((b, i) => assert.throws(() => heard(b), webm.WebmError, `Fall ${i}`));

  const isOgg = soundOnly['audio/ogg'], isMp4 = soundOnly['audio/mp4'], good = ogg('OpusHead', 'OpusTags', 'ton');
  assert.ok(isOgg(good) && isOgg(ogg('\x7fFLAC', 'x')) && isMp4(mp4('soun')));
  const broken = Buffer.from(good);
  broken[broken.length - 1] ^= 1;
  for (const b of [ogg('\x80theora', 'x'), ogg('OVP80', 'x'), Buffer.concat([good, ogg('\x80theora')]), broken, good.subarray(0, good.length - 1), good.subarray(36), Buffer.concat([good, Buffer.from('x')]), Buffer.alloc(0)]) assert.ok(!isOgg(b));
  for (const b of [mp4('vide'), mp4('soun', 'vide'), mp4('soun', 'pict'), mp4(), Buffer.concat([mp4('soun'), box('meta', Buffer.from('bild'))]), Buffer.concat([mp4('soun'), mp4('vide').subarray(12)]), mp4('soun').subarray(0, 60), Buffer.concat([mp4('soun'), Buffer.from('x')]), Buffer.alloc(9)]) assert.ok(!isMp4(b));

  // Sehr viele Angaben zu einer Spur: abgelehnt, kein anderer Fehler
  const many = Buffer.alloc(200000 * 7), one = el(0x73c5, Buffer.from([7]));
  for (let i = 0; i * one.length < many.length; i++) one.copy(many, i * one.length);
  wrong(Buffer.concat([el(0x1a45dfa3), open(0x18538067, el(0x1654ae6b, el(0xae, num(0xd7, 1), num(0x83, 2), str(0x86, 'A_OPUS'), many)))]));
  // Kleine Pakete dürfen die Datei nicht aufblähen, und zu groß wird sie gar nicht erst gebaut
  for (const [n, no] of [[20000, 1], [7000, 2]]) {
    const b = dense(n, no, 60000), out = webm.cut(read(b), { to: 60000, whole: true });
    assert.ok(out.data.length < b.length * 1.4 && packets(read(out.data)).length === n, `${b.length} → ${out.data.length}`);
    assert.throws(() => webm.cut(read(b), { to: 60000, whole: true, maxBytes: 1000 }), webm.TooLarge);
  }
}

async function ownProcess() {
  const fs = require('fs'), path = require('path'), file = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'vb-')), 'probe.js');
  fs.writeFileSync(file, `require(${JSON.stringify(require.resolve('../lib/side-process'))}).answerBytes((m, b) => {
    if (m === 'ende') process.exit(3);
    if (m === 'viel') return { value: 1, data: Buffer.alloc(5000000) };
    return { value: m, data: m === 'nichts' ? null : b };
  });`);
  const send = (about, size, chunks, more) => sideProcess.runBytes(file, { about, size, chunks }, { memoryMb: 64, ms: 5000, maxOutput: 4000000, ...more });
  const big = Buffer.alloc(3000001, 'abc');
  const got = await send({ a: 'ä' }, big.length, [big.subarray(0, 5), big.subarray(5)]);
  assert.ok(got.value.a === 'ä' && got.data.equals(big));
  assert.strictEqual((await send('nichts', 0, [])).data.length, 0);
  assert.ok((await send('viel', 1, [Buffer.from('x')])).stopped);
  assert.strictEqual((await send('ende', big.length, [big])).stopped, 'died');
  assert.ok((await send('kurz', 10, [Buffer.from('x')])).stopped, 'weniger als angekündigt');
  await assert.rejects(send('x', 10, (async function* () {
    yield Buffer.from('x');
    throw new Error('weg');
  })()), /weg/);
  assert.strictEqual((await send('x', 10, (async function* () {
    yield await new Promise(() => {});
  })(), { ms: 300 })).stopped, 'time');

  // Insgesamt warten höchstens queued
  const enter = turns({ running: 1, mine: 1, waiting: 1, queued: 1, waitMs: 5000, message: 'voll' }), leave = await enter(1), next = enter(2);
  await assert.rejects(enter(3), { status: 429 });
  leave();
  (await next)();
}

/** Ruft fn mit nachgebauter Datenbank auf; saved enthält, was gespeichert würde */
async function withoutDb(fn) {
  const mods = { db: require('../lib/db'), settings: require('../lib/settings'), uploads: require('../lib/uploads'), storage: require('../lib/storage') };
  const before = [mods.db.one, mods.db.query, mods.settings.get, mods.uploads.checkBuffer, mods.storage.payer, mods.storage.run], saved = {};
  mods.db.query = async (sql, a) => {
    if (/^UPDATE/.test(sql)) saved.audio = a[4];
    if (/count\(\*\)/.test(sql)) return { rows: [{ n: 0 }] };
    return { rows: [], rowCount: 1 };
  };
  mods.db.one = async (sql, a) => {
    if (/count\(\*\)/.test(sql)) return { n: 0 };
    if (/substring/.test(sql)) return { part: Buffer.from(saved.audio.subarray(a[3] - 1, a[3] - 1 + a[4])) };
    if (/octet_length/.test(sql)) return { track: [], size: saved.audio.length };
    if (/client_key/.test(sql)) return null;
    return { created_by: 1, duration_ms: saved.ms, audio_type: saved.type, can_cut: saved.canCut };
  };
  mods.settings.get = async () => ({ collab: { recordings: true, recordingCamera: true, recordingMaxMinutes: 30 } });
  mods.uploads.checkBuffer = async () => null;
  mods.storage.payer = async () => 1;
  mods.storage.run = async (_, work) => work({ query: async (sql, a) => {
    if (/count\(\*\)/.test(sql)) return { rows: [{ n: 0 }] };
    if (!/INSERT INTO board_recordings/.test(sql)) return { rows: [] };
    Object.assign(saved, { ms: a[4], audio: a[6], type: a[7], canCut: a[8] });
    return { rows: [{ id: 7 }] };
  } }, async () => {});
  try {
    return await fn(saved);
  } finally {
    [mods.db.one, mods.db.query, mods.settings.get, mods.uploads.checkBuffer, mods.storage.payer, mods.storage.run] = before;
  }
}

// Sehr viele Pakete auf beiden Wegen und beim Kürzen: Der Server bleibt ansprechbar und sein Speicher klein
async function load() {
  const { monitorEventLoopDelay } = require('perf_hooks'), LONG = 30 * 60000, user = { id: 1, username: 'a', role: 'user' };
  await withoutDb(async (saved) => {
    const sound = (b, ms) => recordings.create('b', user, { durationMs: ms, track: [], audio: `data:audio/webm;base64,${b.toString('base64')}` }, null);
    const film = (b, ms) => recordings.create('b', user, { durationMs: ms, track: [] }, null, { sent: { camera: b } });
    const calm = async (what, work) => {
      const loop = monitorEventLoopDelay({ resolution: 10 }), rss = process.memoryUsage().rss;
      let top = rss;
      const timer = setInterval(() => (top = Math.max(top, process.memoryUsage().rss)), 20);
      loop.enable();
      try {
        return await work();
      } finally {
        loop.disable();
        clearInterval(timer);
        // Früher standen hier mehrere Sekunden und Hunderte MB, heute einige zehn; dazwischen ist Platz für langsame Rechner
        assert.ok(loop.max < 1.5e9 && top - rss < 200 * 1048576, `${what}: Ereignisschleife ${Math.round(loop.max / 1e6)} ms, Speicher +${Math.round((top - rss) / 1048576)} MB`);
      }
    };
    const refused = { status: 400 };
    await calm('eine Million Tonpakete auf sechs Sekunden', () => assert.rejects(sound(dense(1000000, 1, 6000), 6000), refused));
    await calm('eine Million Bilder auf sechs Sekunden', () => assert.rejects(film(dense(1000000, 2, 6000), 6000), refused));
    await calm('eine Million Bilder auf dreißig Minuten', () => assert.rejects(film(dense(1000000, 2, LONG), LONG), refused));
    // Gerade noch erlaubt: 2,5 ms je Paket
    await calm('700000 Tonpakete', () => sound(dense(700000, 1, LONG), LONG));
    assert.ok(saved.canCut && saved.audio.length < 6e6);
    await calm('700000 Tonpakete kürzen', () => recordings.cut('b', '7', user, 'owner', { from: 1000, to: LONG, durationMs: LONG }, async () => ({ user, role: 'owner' })));
    await calm('200000 Bilder', () => film(dense(200000, 2, LONG), LONG));

    // Was gespeichert wird: neu verpackt, unverändert ohne Kürzen, oder gar nichts
    const tone = sample(6000, { video: false });
    await sound(tone, 6000);
    assert.ok(saved.canCut && !saved.audio.equals(tone));
    await sound(laced(tone, '<TON-0>'), 6000);
    assert.ok(!saved.canCut && saved.audio.equals(laced(tone, '<TON-0>')) && !recordings.contents(saved.type, saved.canCut).canCut);
    // Im Ausschnitt bleibt nichts übrig: Die Meldung nennt den Grund, die Fassung bleibt
    const user1 = { user, role: 'owner' }, trim = (from, to) => recordings.cut('b', '7', user, 'owner', { from, to, durationMs: 6000 }, async () => user1);
    await film(sample(6000, { audio: false }), 6000);
    const whole = saved.audio;
    await assert.rejects(trim(2100, 3900), { status: 422, message: /Kamerabild nicht schneiden/ });
    await sound(sample(1000, { video: false }), 6000);
    await assert.rejects(trim(3000, 6000), { status: 422, message: /keinen Ton/ });
    await film(sample(6000, { audio: false }), 6000);
    assert.ok(saved.audio.equals(whole));
    // Beim Annehmen: kein vollständiges Bild, also nichts zu speichern
    const none = sample(6000, { audio: false });
    for (let at = none.indexOf('<BILD-'); at > 0; at = none.indexOf('<BILD-', at + 1)) none[at - 3] |= 1;
    delete saved.audio;
    await assert.rejects(film(none, 6000), refused);
    for (const b of [sample(6000), sample(6000, { codec: 'V_VP9' }), laced(sample(6000), '\x10\0\0<BILD-0>')]) await assert.rejects(sound(b, 6000), refused);
    await assert.rejects(recordings.create('b', user, { durationMs: 6000, track: [], audio: `data:audio/mp4;base64,${mp4('soun', 'vide').toString('base64')}` }, null), refused);
    for (const key of ['kurz', 'x'.repeat(65), 'mit leerzeichen und mehr', {}, 5, 1234567890123456, ['abcdef0123456789']]) await assert.rejects(recordings.create('b', user, { durationMs: 6000, track: [], key }, null), refused);
    assert.ok(!('audio' in saved), 'abgelehnt und doch gespeichert');
  });
}

module.exports = { run, sample, times, laced, ogg, mp4 };
