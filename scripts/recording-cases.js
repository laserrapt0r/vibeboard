'use strict';
// Kamerabild und Kürzen von Rundgängen (lib/webm.js, lib/recordings.js), aufgerufen von test-packages.js. sample baut Aufnahmen, wie Browser sie schreiben;
// Bild und Ton tragen ihre Zeit als Text, daran ist zu sehen, was eine gekürzte Datei noch enthält.
const assert = require('assert');
const webm = require('../lib/webm');
const recordings = require('../lib/recordings');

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
const frame = (t, key) => Buffer.concat([Buffer.from([key ? 0x10 : 0x11, 0, 0]), Buffer.from(`<BILD-${t}>`)]);

/** Aufnahme von ms Millisekunden: Ton alle 20, Bild alle 50, ein vollständiges Bild alle keyEvery */
function sample(ms, { audio = true, video = true, keyEvery = 2000, codec = 'V_VP8', known = false, group = false, tag = '' } = {}) {
  const tracks = el(0x1654ae6b,
    ...(audio ? [el(0xae, num(0xd7, 1), num(0x73c5, 11), num(0x83, 2), str(0x86, 'A_OPUS'), str(0x63a2, 'OpusHead-Probe'), el(0xe1, num(0x9f, 1)))] : []),
    ...(video ? [el(0xae, num(0xd7, 2), num(0x73c5, 12), num(0x83, 1), str(0x86, codec), str(0x536e, 'Kamera von GEHEIM'), el(0xe0, num(0xb0, 480), num(0xba, 360)))] : []));
  const clusters = [];
  for (let c = 0; c < ms; c += 1000) {
    const parts = [num(0xe7, c)];
    for (let t = c; t < Math.min(ms, c + 1000); t += 10) {
      if (audio && t % 20 === 0) parts.push(block(0xa3, 1, t - c, true, Buffer.from(`<TON-${t}>`)));
      if (video && t % 50 === 0) parts.push(group && t % keyEvery ? el(0xa0, block(0xa1, 2, t - c, false, frame(t, false)), num(0xfb, 1)) : block(0xa3, 2, t - c, t % keyEvery === 0, frame(t, t % keyEvery === 0)));
    }
    clusters.push((known ? el : open)(0x1f43b675, ...parts));
  }
  return Buffer.concat([el(0x1a45dfa3, str(0x4282, 'webm')), open(0x18538067, el(0x1549a966, num(0x2ad7b1, 1000000), str(0x5741, 'GEHEIM')), tracks, ...clusters, ...(tag ? [str(0x1254c367, tag)] : []))]);
}
const times = (b, what) => [...b.toString('latin1').matchAll(new RegExp(`<${what}-(\\d+)>`, 'g'))].map((m) => Number(m[1]));
const wrong = (b) => assert.throws(() => webm.read(b), webm.WebmError);

async function run() {
  // Neu verpacken: alles da, nichts Fremdes, wieder lesbar
  for (const o of [{}, { known: true }, { group: true }, { audio: false }, { video: false }]) {
    const raw = sample(6000, { ...o, tag: 'GEHEIM' }), out = webm.cut(webm.read(raw), { to: 6000, whole: true });
    for (const what of ['TON', 'BILD']) assert.deepStrictEqual(times(out.data, what), times(raw, what));
    assert.ok(!out.data.includes('GEHEIM') && recordings.audioType(out.data) === 'audio/webm');
    assert.deepStrictEqual([out.audio, out.video], [o.audio !== false, o.video !== false]);
    const again = webm.read(out.data);
    const order = (f) => ['audio', 'video'].map((k) => f.packets.filter((p) => p.video === (k === 'video')).map((p) => [p.t, p.key]));
    assert.deepStrictEqual(order(again), order(webm.read(raw)));
    // Sprungmarken zeigen auf Abschnitte
    const seg = out.data.indexOf(id(0x18538067)) + 12, marks = [];
    for (let at = out.data.indexOf(id(0x1c53bb6b)); (at = out.data.indexOf(Buffer.from('f10100000000000006', 'hex'), at + 1)) > 0;) marks.push(seg + out.data.readUIntBE(at + 9, 6));
    assert.ok(marks.length && marks.every((m) => out.data.readUInt32BE(m) === 0x1f43b675), 'Sprungmarken');
  }

  // Kürzen: Außerhalb bleibt nichts, das Bild beginnt mit einem vollständigen nach dem Anfang
  const file = webm.read(sample(10000)), part = webm.cut(file, { from: 3010, to: 7005 });
  const sound = times(part.data, 'TON'), pictures = times(part.data, 'BILD');
  assert.deepStrictEqual([sound[0], sound.at(-1), Math.min(...pictures), Math.max(...pictures), part.cameraAt], [3020, 6980, 4000, 7000, 990]);
  const packets = webm.read(part.data).packets, first = packets.filter((p) => p.video);
  assert.ok(first[0].key && first[0].t === 0 && first[1].t === 4050 - 3010 && packets.find((p) => !p.video).t === 10);
  // Noch einmal gekürzt, und nur das Ende
  const twice = webm.cut(webm.read(part.data), { from: 1000, to: 2500 });
  assert.ok(Math.min(...times(twice.data, 'TON')) >= 4010 && Math.max(...times(twice.data, 'TON')) < 5510 && times(twice.data, 'BILD').length === 0 && !twice.video, 'ohne vollständiges Bild kein Bild');
  assert.deepStrictEqual(times(webm.cut(file, { to: 40 }).data, 'TON'), [0, 20]);
  assert.strictEqual(webm.cut(webm.read(sample(3000, { audio: false })), { from: 2100, to: 2900 }), null);
  assert.strictEqual(times(webm.cut(webm.read(sample(3000, { video: false })), { from: 1000, to: 3000, whole: true }).data, 'TON').at(-1), 2980);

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
      webm.cut(webm.read(b), { from: 100, to: 1500 });
    } catch (e) {
      assert.ok(e instanceof webm.WebmError, `Byte ${(i * 37) % 700}: ${e.stack}`);
    }
  }
  const started = Date.now();
  wrong(Buffer.concat([el(0x1a45dfa3), open(0x18538067, Buffer.alloc(20 * 1024 * 1024, Buffer.from('ec80', 'hex')))]));
  wrong(Buffer.concat([el(0x1a45dfa3), open(0x18538067, open(0x1f43b675, Buffer.alloc(20 * 1024 * 1024, Buffer.from('ec80', 'hex'))))]));
  assert.ok(Date.now() - started < 5000, `zu viele Elemente: ${Date.now() - started} ms`);
  // Dreißig Minuten gehen durch
  const long = sample(30 * 60000), t0 = Date.now(), whole = webm.cut(webm.read(long), { from: 60000, to: 29 * 60000 });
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
  console.log('✓ Kamerabild und Kürzen: neu verpackt, wirklich entfernt, Beschädigtes und Feindliches abgelehnt');
}

module.exports = { run, sample, times };
