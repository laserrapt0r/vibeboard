#!/usr/bin/env node
'use strict';
// Prüft die Bereinigung hochgeladener SVG-Dateien (lib/svg-clean.js), die Erkennung von Symbol-Archiven (public/js/shape-import.js)
// und die mitgelieferten Symbolsätze (public/vendor/symbols/). Ohne Datenbank: npm run test:svg
const fs = require('fs');
const path = require('path');
const { cleanSvg, SvgError, TAGS, ALL_ATTRS } = require('../lib/svg-clean');

let failures = 0, checks = 0;
const check = (ok, msg) => {
  checks++;
  if (!ok) {
    failures++;
    console.error('✗ ' + msg);
  }
};
const clean = (svg) => cleanSvg(svg, 'cu-test-0');
const rejects = (svg, what) => {
  try {
    clean(svg);
    check(false, `${what}: sollte abgelehnt werden`);
  } catch (e) {
    check(e instanceof SvgError, `${what}: falscher Fehler ${e.message}`);
  }
};
const flat = (nodes) => JSON.stringify(nodes);

function walk(nodes, fn) {
  for (const n of nodes) {
    if (typeof n === 'string') continue;
    fn(n);
    walk(n.slice(2), fn);
  }
}

// Nur erlaubte Elemente und Attribute, Verweise nur innerhalb der Zeichnung
function safe(result, what) {
  walk(result.nodes, ([tag, attrs]) => {
    check(TAGS.has(tag), `${what}: Element ${tag} durchgekommen`);
    for (const [k, v] of Object.entries(attrs)) {
      check(ALL_ATTRS.has(k), `${what}: Attribut ${k} durchgekommen`);
      check(!/[<>]/.test(v), `${what}: spitze Klammer in ${k}`);
      if (/url\s*\(/i.test(v)) check(/^url\(#[\w.:-]+\)$/.test(v), `${what}: Verweis nach außen in ${k}: ${v}`);
      if (k === 'href') check(/^#[\w.:-]+$/.test(v), `${what}: href nach außen: ${v}`);
      check(!/javascript|data:|http/i.test(v), `${what}: verdächtiger Wert in ${k}: ${v}`);
    }
  });
}

/* ---------- Angriffe ---------- */

const attacks = {
  'Skript und Ereignisse': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="alert(1)"><script>alert(1)</script><rect width="5" height="5" onclick="alert(2)" onmouseover="x()"/></svg>',
  'Link mit javascript:': '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10"><a xlink:href="javascript:alert(1)" href="javascript:alert(1)"><rect width="5" height="5"/></a></svg>',
  'Fremdes HTML': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><foreignObject width="10" height="10"><div xmlns="http://www.w3.org/1999/xhtml"><img src="x" onerror="alert(1)"/></div></foreignObject><rect width="1" height="1"/></svg>',
  'Bilder und externe Verweise': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><image href="https://evil.example/x.png" width="5" height="5"/><use href="https://evil.example/a.svg#x"/><rect width="5" height="5" fill="url(https://evil.example/#g)" stroke="url(javascript:alert(1))" filter="url(#f)"/></svg>',
  'Stile mit Import und Ausdrücken': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><style>@import url(https://evil.example/x.css); .a{fill:url(https://evil.example/);behavior:url(x.htc);stroke:red} rect{background:url(javascript:alert(1))}</style><rect class="a" width="5" height="5" style="fill:expression(alert(1));stroke-width:2"/></svg>',
  'Animation und Ereignisse auf Kindern': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="5" height="5"><animate attributeName="href" to="javascript:alert(1)"/><set attributeName="onclick" to="alert(1)"/></rect></svg>',
  'Text mit Markup': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text x="1" y="5">&lt;img src=x onerror=alert(1)&gt;</text></svg>',
  'Verweis auf fremde Kennung': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="5" height="5" fill="url(#gibtesnicht)" clip-path="url(#auchnicht)"/></svg>',
  'Kennungen mit Sonderzeichen': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="a&quot; onload=&quot;x"><stop offset="0" stop-color="red"/></linearGradient></defs><rect width="5" height="5" fill="url(#a&quot; onload=&quot;x)"/></svg>',
};
for (const [what, svg] of Object.entries(attacks)) {
  let r;
  try {
    r = clean(svg);
  } catch (e) {
    check(e instanceof SvgError, `${what}: unerwarteter Fehler ${e.message}`);
    continue;
  }
  safe(r, what);
  check(!/alert|evil|onload|onclick|onerror|script|foreignObject|image|animate/i.test(flat(r.nodes).replace(/"text",\{[^}]*\},"[^"]*"/g, '')), `${what}: Reste durchgekommen ${flat(r.nodes).slice(0, 200)}`);
}
// Text bleibt Text: Der Browser maskiert ihn beim Einsetzen (public/js/svg-nodes.js)
check(flat(clean(attacks['Text mit Markup']).nodes).includes('<img src=x onerror=alert(1)>'), 'Text wird nicht als Text übernommen');

// NUL und halbe Zeichenpaare lehnt die Datenbank ab, mitsamt der ganzen Portion
for (const [what, t, want] of [['NUL', 'a&#0;b', 'ab'], ['halbes Zeichenpaar', 'a&#xD83D;b', 'ab'], ['Kürzen im Zeichenpaar', 'a'.repeat(199) + '😀', 'a'.repeat(199)], ['ganzes Emoji', 'a😀b', 'a😀b']]) {
  const r = clean(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text x="1" y="5">${t}</text></svg>`);
  check(r.nodes[0][2] === want, `Text mit ${what}: ${JSON.stringify(r.nodes).slice(0, 80)}`);
}

// Verschachtelte Verweise würden die Arbeit des Browsers vervielfachen
const laughs = clean(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><path id="a" d="M0 0h1"/>${Array.from({ length: 6 }, (_, i) => `<g id="l${i + 1}">${`<use href="#${i ? 'l' + i : 'a'}"/>`.repeat(10)}</g>`).join('')}</defs><use href="#l6"/><g id="self"><use href="#self"/></g></svg>`);
let uses = 0;
walk(laughs.nodes, ([tag]) => tag === 'use' && uses++);
check(uses <= 10, `Verschachtelte <use> begrenzt: ${uses}`);
const clones = clean(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><path id="a" d="M0 0h1"/></defs><use href="#a"/><use href="#a" x="2"/></svg>`);
let kept = 0;
walk(clones.nodes, ([tag]) => tag === 'use' && kept++);
check(kept === 2, `Einfache Klone bleiben: ${kept}`);
rejects('<!DOCTYPE svg [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;">]><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><text>&b;</text></svg>', 'Entitäten');
rejects('<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><text>&x;</text></svg>', 'Externe Entität');
rejects('<html><body>kein svg</body></html>', 'Kein SVG');
rejects('<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>', 'Ohne Größe');
rejects('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><script>x</script></svg>', 'Nur Skript');
rejects('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1">' + '<g>'.repeat(60) + '<rect width="1" height="1"/>' + '</g>'.repeat(60) + '</svg>', 'Zu tief');
rejects('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1">' + '<rect width="1" height="1"/>'.repeat(5000) + '</svg>', 'Zu viele Elemente');
rejects('<svg viewBox="0 0 1 1">' + ' '.repeat(600 * 1024) + '</svg>', 'Zu groß');
rejects('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"></svg>', 'Kaputtes XML');

// Laufzeit bei böswilligen Werten: Jede Prüfung muss linear bleiben
const slow = (what, svg) => {
  const t0 = Date.now();
  try {
    clean(svg);
  } catch {}
  check(Date.now() - t0 < 1500, `${what}: ${Date.now() - t0} ms`);
};
slow('transform mit vielen Leerzeichen', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1" transform="${'translate(1)   '.repeat(400)}x"/></svg>`);
slow('Farbe mit vielen Leerzeichen', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1" fill="rgb(${' 1'.repeat(9000)}"/></svg>`);
slow('Stil ohne Klammern', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><style>${'a'.repeat(200000)}</style><rect width="1" height="1"/></svg>`);
slow('Stil mit offenen Kommentaren', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><style>${'/*@'.repeat(60000)}</style><rect width="1" height="1"/></svg>`);
slow('Viele Zahlen im Pfad', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M${' 1.5'.repeat(4000)}"/></svg>`);
check(flat(clean('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="1" height="1" transform="translate(1 2) scale(2), rotate(45)"/></svg>').nodes).includes('translate(1 2) scale(2), rotate(45)'), 'Gültige Transformation bleibt');
check(!flat(clean('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="1" height="1" transform="translate(1) url(x)"/></svg>').nodes).includes('transform'), 'Ungültige Transformation entfällt');
check(flat(clean('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><style>/* x */ @import url(a.css); .a, .b { fill: #123456 } @media print { .a { fill: red } }</style><rect class="b" width="1" height="1"/></svg>').nodes).includes('#123456'), 'Stilregel nach @import und Kommentar erkannt');

// Volle erlaubte Größe: Regeln mal Elemente, kaputte Stellen in Massen, leere Elemente, Namensräume. Früher waren es 16 s, 4 s und 1 s.
// Gemessen liegen alle unter 0,3 s. Die Grenze ist weit gesteckt, denn die CI rechnet mal schneller und mal langsamer.
const HEAD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">', FULL = 510 * 1024;
const fill = (from, unit, to) => from + unit.repeat(Math.floor((FULL - from.length - to.length) / unit.length)) + to;
const many = '<g/>'.repeat(3900) + '<rect width="1" height="1"/></svg>';
const hostile = {
  'Regeln mal Elemente': (() => {
    const block = `<style>${'g,'.repeat(31990)}g{fill:red}</style>`;
    return HEAD + block.repeat(Math.floor((FULL - HEAD.length - many.length) / block.length)) + many;
  })(),
  'erlaubte Regeln mal Elemente': `${HEAD}<style>${Array.from({ length: 4900 }, (_, i) => `.k${i % 40}{fill:red;stroke:blue}`).join('').slice(0, 125000)}</style>${`<g class="${Array.from({ length: 20 }, (_, i) => `k${i}`).join(' ')}"/>`.repeat(3900)}<rect width="1" height="1"/></svg>`,
  'spitze Klammern im Attribut': fill(`${HEAD}<g a="`, '<', ''),
  'kaputte Attribute': fill(`${HEAD}<g `, 'a ', '/></svg>'),
  'leere Elemente': fill(HEAD, '<a/>', '</svg>'),
  'offene Elemente': fill(HEAD, '<g>', ''),
  'verschachtelte Namensräume': `${HEAD}${Array.from({ length: 12000 }, (_, i) => `<g xmlns:p${i}="u">`).join('')}${'</g>'.repeat(12000)}</svg>`,
  'Namensräume nebeneinander': (() => {
    let s = `${HEAD}<g `;
    for (let i = 0; s.length < FULL - 60; i++) s += `xmlns:p${i}="u" `;
    return `${s}/></svg>`;
  })(),
  'transform mit viel Leerraum': fill(HEAD, `<g transform="x${' '.repeat(1997)}x"/>`, '<rect width="1" height="1"/></svg>'),
  'gültiges transform mit viel Leerraum': fill(HEAD, `<g transform="scale(1)${' '.repeat(980)}scale(${' '.repeat(980)}1)"><path d="M0 0"/></g>`, '</svg>'),
  'Verweise auf große Gruppen': `${HEAD}<g id="a">${'<rect width="1" height="1"/>'.repeat(1900)}</g>${'<use href="#a"/>'.repeat(1900)}</svg>`,
  'Zahlen im Pfad': fill(HEAD, `<path d="M${'1.1e'.repeat(4900)}"/>`, '</svg>'),
};
for (const [what, svg] of Object.entries(hostile)) {
  check(svg.length <= 512 * 1024, `${what}: Probe zu groß`);
  slow(what, svg);
}
rejects(hostile['Regeln mal Elemente'], 'Zu viele Stilregeln');
rejects(hostile['leere Elemente'], 'Zu viele verworfene Elemente');
rejects(hostile['verschachtelte Namensräume'], 'Tiefe vor dem Einlesen');
// Dateien, wie sie Zeichenprogramme schreiben: viele Namensräume, Metadaten, „>“ und „<“ an Stellen, die keine Elemente sind
const inkscape = clean(`<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!-- Created with Inkscape (http://www.inkscape.org/) <g><g><g> -->
<svg width="210mm" height="297mm" viewBox="0 0 210 297" version="1.1" id="svg5" inkscape:version="1.2" sodipodi:docname="a > b.svg"
  xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" xmlns="http://www.w3.org/2000/svg" xmlns:svg="http://www.w3.org/2000/svg"
  xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:cc="http://creativecommons.org/ns#" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <sodipodi:namedview id="n" pagecolor="#ffffff"><inkscape:grid type="xygrid"/></sodipodi:namedview>
  <metadata><rdf:RDF><cc:Work rdf:about=""><dc:format>image/svg+xml</dc:format><dc:type rdf:resource="http://purl.org/dc/dcmitype/StillImage"/></cc:Work></rdf:RDF></metadata>
  ${'<g inkscape:label="a > b" inkscape:groupmode="layer">'.repeat(30)}<path style="fill:#ff0000" d="M 1,1 2,2" transform="matrix(1,0,0,1,\n   5,5)   translate( 2 , 3 )"/>${'</g>'.repeat(30)}
</svg>`);
check(flat(inkscape.nodes).includes('"fill":"#ff0000"') && flat(inkscape.nodes).includes('matrix(1,0,0,1, 5,5) translate( 2 , 3 )'), `Inkscape: ${flat(inkscape.nodes).slice(-200)}`);
const illustrator = clean(`<?xml version="1.0" encoding="utf-8"?>
<!-- Generator: Adobe Illustrator 27.0, SVG Export Plug-In -->
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg version="1.1" id="Ebene_1" xmlns:x="http://ns.adobe.com/Extensibility/1.0/" xmlns:i="http://ns.adobe.com/AdobeIllustrator/10.0/" xmlns:graph="http://ns.adobe.com/Graphs/1.0/"
  xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" x="0px" y="0px" viewBox="0 0 64 64" style="enable-background:new 0 0 64 64;" xml:space="preserve">
<style type="text/css"><![CDATA[ .st0{fill:#1D71B8;} g > g > .x{fill:red} ]]></style>
<switch><foreignObject requiredExtensions="http://ns.adobe.com/AdobeIllustrator/10.0/"><i:pgfRef xlink:href="#a"/></foreignObject><g i:extraneous="self"><polygon class="st0" points="1,1 2,2 3,1 "/></g></switch>
${'<g xmlns:xlink="http://www.w3.org/1999/xlink"><rect class="st0" width="1" height="1"/></g>'.repeat(300)}
<i:pgf id="a"><![CDATA[ ${'<g>'.repeat(200)} ]]></i:pgf></svg>`);
check(flat(illustrator.nodes).includes('"fill":"#1d71b8"') && flat(illustrator.nodes).includes('"points":"1,1 2,2 3,1"'), `Illustrator: ${flat(illustrator.nodes).slice(0, 200)}`);
// Reihenfolge der Regeln wie bisher: Die spätere gewinnt, gleich ob Element, Klasse oder Kennung
const css = (rules, el) => flat(clean(`${HEAD}<style>${rules}</style>${el}</svg>`).nodes);
check(css('#null{fill:red} #undefined{fill:red}', '<rect width="1" height="1"/>').includes('red') === false, 'Regel für eine Kennung trifft nur Elemente mit dieser Kennung');
check(css('.a{fill:red;stroke:blue} rect{fill:green} #x{stroke:black}', '<rect id="x" class="a" width="1" height="1"/>').includes('"fill":"green","stroke":"black"'), 'spätere Stilregel gewinnt');
check(css('.b{fill:red} .a{fill:green} .b{stroke:blue}', '<rect class="a b" width="1" height="1" style="stroke:black"/>').includes('"fill":"green","stroke":"black"'), 'Reihenfolge je Eigenschaft, style="" zuletzt');

/* ---------- Prüfen neben dem Server ---------- */

let security = { requireVirusScan: false }; // ohne Datenbank
require('../lib/settings').get = async () => ({ security, collab: { ownShapes: true } });

// Beide Wege, auf denen SVG-Dateien hochgeladen werden, mit Virenscan. Datenbank, Anmeldung und Scanner sind hier ersetzt.
async function scans() {
  const db = require('../lib/db'), auth = require('../lib/auth'), scanner = require('../lib/virusscan');
  const { Router } = require('../lib/router');
  const router = new Router();
  require('../lib/routes/own-shapes').register(router);
  require('../lib/routes/shape-packs').register(router);
  let stored = 0, inTx = false, scanned = [], mode = 'ok', audits = [];
  const pack = { id: '0123456789ab', user_id: 1, team_id: null, groups: [] };
  const query = async (sql, args) => {
    if (/INSERT INTO (own_shapes|shape_pack_icons)/.test(sql)) stored++;
    if (/INSERT INTO audit/.test(sql)) audits.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    if (/FROM own_shape_packs|FROM shape_packs/.test(sql)) return { rows: [pack], rowCount: 1 };
    return { rows: /last/.test(sql) ? [{ last: -1, count: 0, bytes: 0 }] : /added_by/.test(sql) ? [{ icons: 0, bytes: 0 }] : [], rowCount: 1 };
  };
  const keep = { query: db.query, tx: db.tx, requireUser: auth.requireUser, requireAdmin: auth.requireAdmin, configured: scanner.configured, scanBuffer: scanner.scanBuffer };
  db.query = query;
  db.tx = async (fn) => {
    inTx = true;
    try {
      return await fn({ query });
    } finally {
      inTx = false;
    }
  };
  // Die Sitzung wird nach dem Prüfen neu gelesen, nicht aus dem Zwischenspeicher
  {
    let row = { id: 9, role: 'user', status: 'active', session_idle: 0 }, reads = 0;
    const { one } = db, req = () => ({ headers: { cookie: 'vb_sid=probe' }, socket: {} });
    db.one = async () => (reads++, row && { ...row });
    const mine = req();
    check((await auth.requireUser(mine)).id === 9 && reads === 1, 'Sitzung gelesen');
    row = null;
    check((await auth.requireUser(req())).id === 9 && reads === 1, 'kurz darauf aus dem Zwischenspeicher');
    auth.forgetRead(mine);
    check(await auth.requireUser(mine).then(() => 0, (e) => e.status) === 401 && reads === 2, 'nach forgetRead zählt die Datenbank');
    db.one = one;
  }
  let calls = 0, forgot = 0;
  const { forgetRead } = auth;
  auth.forgetRead = () => forgot++;
  auth.requireUser = auth.requireAdmin = async () => {
    calls++;
    // Während des Prüfens abgemeldet: Das merkt nur, wer danach noch einmal fragt
    if (mode === 'abgemeldet' && forgot) throw Object.assign(new Error('Bitte melde dich an.'), { status: 401 });
    return { id: 1, role: 'admin' };
  };
  scanner.configured = () => mode !== 'fehlt';
  scanner.scanBuffer = async (buf) => {
    check(!inTx, 'Der Virenscan läuft außerhalb der Transaktion');
    scanned.push(buf.toString());
    if (mode === 'weg') throw new Error('Virenscanner nicht erreichbar');
    return buf.includes('fund') ? { clean: false, virus: 'Test.Fund' } : { clean: true };
  };
  const rect = (note) => `${HEAD}<!-- ${note} --><rect width="1" height="1"/></svg>`;
  const send = async (path, svgs) => {
    stored = 0;
    scanned = [];
    audits = [];
    const { handler, params } = router.match('POST', path);
    const req = Object.assign(require('stream').Readable.from([Buffer.from(JSON.stringify({ icons: svgs.map((svg, i) => ({ name: `n${i}`, svg })) }))]), { headers: {}, socket: {}, method: 'POST' });
    let text = '';
    try {
      await handler(req, { writeHead() {}, end: (t) => (text = String(t)) }, { params, url: new URL('http://x/') });
    } catch (e) {
      if (!e.status) throw e;
      return { status: e.status, error: e.message };
    }
    return JSON.parse(text);
  };
  for (const path of ['/api/own-shapes/0123456789ab/icons', '/api/admin/shape-packs/0123456789ab/icons']) {
    security = { requireVirusScan: true, virusScanFailOpen: false };
    mode = 'ok';
    let r = await send(path, [rect('sauber'), rect('fund'), 'kein Bild', '', rect('auch sauber')]);
    check(r.added?.length === 2 && stored === 2, `${path}: Sauberes wird abgelegt ${JSON.stringify(r)}`);
    check(r.rejected?.length === 3 && r.rejected.some((x) => x.reason.includes('Test.Fund')), `${path}: Fund abgelehnt ${JSON.stringify(r.rejected)}`);
    check(scanned.length === 3 && scanned[1] === rect('fund'), `${path}: geprüft wird das Original, Falsches erst gar nicht`);
    check(audits.some((a) => a.includes('Test.Fund')), `${path}: Fund steht im Sicherheitsprotokoll`);
    mode = 'abgemeldet';
    forgot = 0;
    r = await send(path, [rect('sauber')]);
    check(r.status === 401 && stored === 0 && calls >= 2, `${path}: nach dem Abmelden wird nichts abgelegt ${JSON.stringify(r)}`);
    mode = 'weg';
    r = await send(path, Array(20).fill(rect('sauber')));
    check(r.status === 422 && /nicht erreichbar/.test(r.error) && scanned.length === 1 && stored === 0, `${path}: Scanner weg, sofort Schluss ${JSON.stringify(r)} ${scanned.length}`);
    security.virusScanFailOpen = true;
    r = await send(path, Array(20).fill(rect('sauber')));
    check(r.added?.length === 20 && scanned.length === 1, `${path}: ungeprüft erlaubt, gewartet wird nur einmal ${scanned.length}`);
    const open = audits.filter((a) => a.includes('upload_unscanned'));
    check(open.length === 2 && open[1].includes('"count":19'), `${path}: ein Eintrag für alle übrigen ${open}`);
    mode = 'ok';
    r = await send(path, [...Array(30).fill('kein Bild'), rect('fund'), rect('fund 2')]);
    const blocked = audits.filter((a) => a.includes('upload_blocked'));
    check(r.rejected?.length === 32 && blocked.length === 3 && blocked.some((a) => a.includes('"count":30')), `${path}: Falsches zusammengefasst, Funde einzeln ${blocked}`);
    mode = 'fehlt';
    r = await send(path, [rect('sauber'), rect('sauber')]);
    check(r.status === 422 && /kein Virenscanner/.test(r.error) && stored === 0, `${path}: ohne Scanner gesperrt ${JSON.stringify(r)}`);
    security.requireVirusScan = false;
    r = await send(path, [rect('sauber')]);
    check(r.added?.length === 1, `${path}: ohne Scanner bewusst erlaubt`);
  }
  // Die Nummer eines gelöschten Symbols kommt nicht wieder: Boards nennen Symbole mit ihr und zeigten sonst ein anderes
  {
    const admins = { ...pack, next_n: 0 }, nums = [], { query: q, tx } = db;
    db.query = async (sql, args) => {
      if (/^SELECT \* FROM shape_packs/.test(sql)) return { rows: [{ ...admins }], rowCount: 1 };
      if (/FROM shape_pack_icons/.test(sql) && /last/.test(sql)) return { rows: [{ last: /max\(n\)/.test(sql) ? Math.max(-1, ...nums) : args[1] - 1, count: nums.length, bytes: 0 }], rowCount: 1 };
      if (/INSERT INTO shape_pack_icons/.test(sql)) nums.push(args[1]);
      if (/next_n = next_n \+ \$3/.test(sql)) admins.next_n += args[2];
      return { rows: [], rowCount: 1 };
    };
    db.tx = (fn) => fn({ query: db.query });
    const add = async () => (await send('/api/admin/shape-packs/0123456789ab/icons', [rect('sauber'), rect('auch')])).added.map((x) => x.key);
    const first = await add();
    nums.pop();
    const second = await add();
    check(new Set([...first, ...second]).size === 4, `Kennungen nach dem Löschen: ${first} ${second}`);
    Object.assign(db, { query: q, tx });
  }
  auth.addToLimit('own-shapes-ms:1', 10 * 60000, 31000);
  const spent = await send('/api/own-shapes/0123456789ab/icons', [rect('sauber')]);
  check(spent.status === 429 && scanned.length === 0, `Rechenzeit verbraucht: ${JSON.stringify(spent)}`);
  security = { requireVirusScan: false };
  Object.assign(db, { query: keep.query, tx: keep.tx });
  Object.assign(auth, { forgetRead, requireUser: keep.requireUser, requireAdmin: keep.requireAdmin });
  Object.assign(scanner, { configured: keep.configured, scanBuffer: keep.scanBuffer });
}

// Eine Stilregel gilt für tausende Elemente: Das Ergebnis wüchse auf 80 MB, bei drei Prüfungen zugleich über jede Grenze des Containers. Es
// muss deshalb schon beim Umwandeln enden, nicht erst am fertigen Text.
function growth() {
  const real = JSON.stringify;
  let longest = 0;
  JSON.stringify = (...a) => {
    const out = real(...a);
    longest = Math.max(longest, out.length);
    return out;
  };
  try {
    const rule = `<style>path{stroke-dasharray:${'1 '.repeat(9995)}1}</style>`;
    rejects(`${HEAD}${rule}${'<path d="M0"/>'.repeat(3900)}</svg>`, 'Stilregel an tausenden Elementen');
    rejects(`${HEAD}<text>\u4e2d</text>${rule}${'<path d="M0"/>'.repeat(3900)}</svg>`, 'dasselbe mit breiten Zeichen');
    check(!!clean(`${HEAD}${rule}${'<path d="M0"/>'.repeat(10)}</svg>`), 'Lange Strichfolge an wenigen Elementen bleibt erlaubt');
  } finally {
    JSON.stringify = real;
  }
  // Ein langer Pfad kommt vollständig an oder lehnt die Datei ab, er fehlt nie stillschweigend
  const line = (n) => 'M0 0' + 'L1 2'.repeat(n);
  check(JSON.stringify(clean(`${HEAD}<path d="${line(10000)}"/><rect width="1" height="1"/></svg>`)).length > 40000, 'Pfad mit 10000 Punkten bleibt erhalten');
  check(JSON.stringify(clean('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><g transform="matrix(0.00412,0,0,0.00412,1,1)"><path d="M0 0L60000 60000"/></g></svg>')).includes('0.00412'), 'Kleine Skalierung bleibt genau');
  rejects(`${HEAD}<path d="${line(80000)}"/><rect width="1" height="1"/></svg>`, 'Pfad über der Grenze');
  check(longest < 1024 * 1024, `Zwischenergebnis mit ${longest} Zeichen`);
}

const uploadsLib = require('../lib/uploads');
async function uploads() {
  const { clean: cleanAll, store, LIMITS } = require('../lib/shape-upload');
  const good = `${HEAD}<defs><linearGradient id="g"/></defs><rect width="1" height="1" fill="url(#g)"/></svg>`;
  // Währenddessen muss der Server weiter antworten: Gemessen wird die längste Lücke zwischen zwei Zeitgebern
  let last = Date.now(), gap = 0;
  const tick = setInterval(() => {
    gap = Math.max(gap, Date.now() - last);
    last = Date.now();
  }, 10);
  const files = [{ name: 'Gut', svg: good }, ...Object.entries(hostile).map(([name, svg]) => ({ name, svg })), { name: 'Leer', svg: '' }, { name: 'Falsch', svg: 7 }, { name: 'Auch gut', svg: good }];
  const running = cleanAll(files, { userId: 1, prefix: () => 's' });
  const second = await cleanAll([], { userId: 1, prefix: () => 's' }).then(() => null, (e) => e);
  check(second?.status === 429, 'Je Person läuft nur ein Aufruf');
  const out = await running;
  clearInterval(tick);
  check(gap < 700, `Der Server stand ${gap} ms`);
  check(out.length === files.length && out.every((x, i) => x.name === files[i].name) && !!out[0].drawing && !!out.at(-1).drawing, 'Jede Datei hat ihr Ergebnis, Gutes bleibt gut');
  check(flat(out[0].drawing.nodes) === flat(out.at(-1).drawing.nodes) && flat(out[0].drawing.nodes).includes('"id":"s-0"'), 'Kennungen verraten nichts über Paket und Nummer');

  // Zeitgrenze: Der Thread endet, die übrigen Dateien bekommen einen neuen
  const { fileMs } = LIMITS;
  LIMITS.fileMs = 1;
  const late = await cleanAll([{ name: 'a', svg: hostile['Zahlen im Pfad'] }], { userId: 1, prefix: () => 's' });
  LIMITS.fileMs = fileMs;
  check(late[0].reason === 'Zeichnung zu umfangreich', `Zeitgrenze ${JSON.stringify(late).slice(0, 200)}`);
  // Rechenzeit wird gemeldet, auch wenn etwas abgelehnt wird
  let spent = 0;
  await cleanAll([{ name: 'a', svg: hostile['Zahlen im Pfad'] }], { userId: 1, prefix: () => 's', spent: (ms) => (spent += ms) });
  check(spent > 0, 'Rechenzeit gemeldet');
  // Mehr Aufrufe als Plätze: Alle kommen dran, danach ist alles frei
  const crowd = await Promise.all([1, 2, 3, 4].map((userId) => cleanAll([{ name: 'a', svg: good }], { userId, prefix: () => 's' })));
  check(crowd.every((x) => x[0].drawing), 'Wartende kommen dran');

  // Volle Plätze: Warten endet nach einer Frist, Getrennte geben ihren Platz frei, und die Administration hat eigene Plätze
  {
    const { EventEmitter } = require('events');
    const one = [{ name: 'a', svg: good }], opt = (userId, o = {}) => ({ userId, prefix: () => 's', ...o });
    const status = (p) => p.then(() => 'ok', (e) => e.status);
    // Wer hier wartet, hält seinen Platz, bis open() kommt
    let open;
    const gate = new Promise((go) => (open = go)), { scanMany } = uploadsLib;
    uploadsLib.scanMany = async (bufs, ctx) => {
      if (ctx.userId === 'halt1' || ctx.userId === 'halt2') await gate;
      return { reasons: bufs.map(() => null), failed: null };
    };
    const { waitMs } = LIMITS;
    const held = ['halt1', 'halt2'].map((id) => status(cleanAll(one, opt(id))));
    check(await status(cleanAll(one, opt('admin', { admin: true }))) === 'ok', 'Administration kommt trotz voller Plätze dran');
    LIMITS.waitMs = 50;
    check(await status(cleanAll(one, opt('wartet'))) === 429, 'Warten endet mit 429');
    LIMITS.waitMs = 60000;
    const socket = new EventEmitter(), left = status(cleanAll(one, opt('weg', { req: { socket } })));
    socket.emit('close');
    check(await left === 429 && socket.listenerCount('close') === 0, 'Wer die Verbindung trennt, verlässt die Schlange');
    const next = status(cleanAll(one, opt('danach')));
    open();
    check((await Promise.all([...held, next])).join() === 'ok,ok,ok', 'Danach geht es weiter');
    LIMITS.waitMs = waitMs;
    uploadsLib.scanMany = scanMany;
  }

  const put = [], size = out[0].size;
  const cleaned = [out[0], { name: 'x', reason: 'leer' }, out[0], out[0]];
  const run = (stat, limits) => store(cleaned, stat, limits, async (_d, _name, n) => put.push(n));
  let done = await run({ last: 4, count: 1, bytes: 0 }, { maxIcons: 3, maxBytes: 1e6 });
  check(put.join() === '5,6' && done.rejected.map((x) => x.reason).join() === 'leer,Das Paket ist voll.', 'Nummern und Grenze des Pakets');
  done = await run({ last: -1, count: 0, bytes: 0 }, { maxIcons: 9, maxBytes: 1e6, room: { icons: 9, bytes: size } });
  check(done.added.length === 1 && done.rejected.at(-1).reason === 'Deine Grenze für eigene Formen ist erreicht.', 'Gesamtgrenze der Person');
}

/* ---------- Was erhalten bleibt ---------- */

const gradient = clean(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="18mm" height="18mm" viewBox="0 0 18 18">
  <defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0078d4"/><stop offset="1" style="stop-color:#5ea0ef"/></linearGradient>
  <clipPath id="c"><rect width="9" height="9"/></clipPath></defs>
  <style>.cls-1{fill:#ff9900;stroke:none}</style>
  <g transform="translate(1 1)" clip-path="url(#c)"><path class="cls-1" d="M1.123456,2.987654L3.5.5Z"/><circle cx="4" cy="4" r="3" fill="url(#g1)"/><use xlink:href="#g1"/></g>
  <text x="2" y="16" font-family="Segoe UI, sans-serif" font-size="4" text-anchor="middle">SQL</text></svg>`);
safe(gradient, 'Verlauf');
const g = flat(gradient.nodes);
check(gradient.vb.join() === '0,0,18,18', 'viewBox fehlt');
check(g.includes('"fill":"url(#cu-test-0-0)"') && g.includes('"id":"cu-test-0-0"'), 'Verlauf umbenannt und verbunden');
check(g.includes('"clip-path":"url(#cu-test-0-1)"'), 'Beschneidung umbenannt');
check(g.includes('"fill":"#ff9900"'), 'Stilregel der Klasse übernommen');
check(g.includes('"stop-color":"#5ea0ef"'), 'style="" übernommen');
check(g.includes('M1.1235,2.9877L3.5 0.5Z'), `Zahlen gekürzt, Kurzschreibweise getrennt: ${g.match(/"d":"[^"]*"/)}`);
check(g.includes('"SQL"'), 'Text erhalten');
check(clean('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"><rect width="64" height="32"/></svg>').vb.join() === '0,0,64,32', 'Größe aus width/height');

/* ---------- Archiv-Erkennung ---------- */

async function imports() {
  const { planImport } = await import(path.join(__dirname, '..', 'public', 'js', 'shape-import.js'));
  // Aufbau wie in den Archiven der Hersteller, nur die Pfade (keine Dateien der Hersteller im Repo)
  const aws = planImport([
    'Architecture-Service-Icons_07312026/Arch_Compute/16/Arch_Amazon-EC2_16.svg', 'Architecture-Service-Icons_07312026/Arch_Compute/64/Arch_Amazon-EC2_64.svg',
    'Architecture-Service-Icons_07312026/Arch_Compute/48/Arch_Amazon-EC2_48.svg', '__MACOSX/Architecture-Service-Icons_07312026/Arch_Compute/64/._Arch_Amazon-EC2_64.svg',
    'Resource-Icons_07312026/Res_General-Icons/Res_48_Dark/Res_User_48_Dark.svg', 'Resource-Icons_07312026/Res_General-Icons/Res_48_Light/Res_User_48_Light.svg',
    'Resource-Icons_07312026/Res_Storage/Res_Amazon-Simple-Storage-Service_Bucket_48.svg', 'Category-Icons_07312026/Arch-Category_64/Arch-Category_Compute_64.svg',
    'Architecture-Service-Icons_07312026/Arch_Compute/64/Arch_Amazon-EC2_64.png',
  ], 'Icon-package_07312026.zip');
  check(aws.vendor === 'aws' && aws.items.length === 4, `AWS: ${aws.vendor} ${aws.items.length}`);
  const ec2 = aws.items.find((i) => i.name === 'Amazon EC2');
  check(ec2?.group === 'Compute' && ec2.path.endsWith('_64.svg'), `AWS: Größe 64 bevorzugt ${JSON.stringify(ec2)}`);
  check(aws.items.find((i) => i.name === 'User')?.path.includes('Light'), 'AWS: helle Fassung bevorzugt');
  check(aws.items.some((i) => i.group === 'Storage (Resources)' && i.name === 'Amazon Simple Storage Service Bucket'), 'AWS: Ressourcen-Gruppe');
  const azure = planImport(['Azure_Public_Service_Icons/Icons/compute/10021-icon-service-Virtual-Machine.svg', 'Azure_Public_Service_Icons/Icons/iot/10182-icon-service-IoT-Hub.svg', 'Azure_Public_Service_Icons/Microsoft_Terms_of_Use.pdf'], 'x.zip');
  check(azure.vendor === 'azure' && azure.items[0].name === 'Virtual Machine' && azure.items[0].group === 'Compute' && azure.items[1].group === 'IOT' && azure.skipped === 1, `Azure: ${JSON.stringify(azure.items)}`);
  const gcp = planImport(['Unique Icons/Cloud Run/SVG/CloudRun-512-color-rgb.svg', 'Unique Icons/Cloud Run/PNG/CloudRun-512-color-rgb.png', 'Category Icons/AI _ Machine Learning/SVG/AIMachineLearning-512-color.svg'], 'core.zip');
  check(gcp.vendor === 'gcp' && gcp.items.some((i) => i.name === 'Cloud Run' && i.group === 'Products') && gcp.items.some((i) => i.name === 'AI Machine Learning' && i.group === 'Categories'), `Google Cloud: ${JSON.stringify(gcp.items)}`);
  const own = planImport(['meine-symbole/netz/router_64.svg', 'meine-symbole/netz/router_32.svg', 'meine-symbole/netz/switch-dark.svg', 'meine-symbole/.DS_Store'], 'meine-symbole.zip');
  check(own.vendor === 'generic' && own.items.length === 2 && own.items[0].group === 'netz' && own.items.find((i) => i.name === 'router').path.endsWith('_64.svg'), `Eigenes Archiv: ${JSON.stringify(own.items)}`);
  const models = planImport(['Switch 2960.svg', 'Switch 3750.svg', 'Hub_24.svg', 'Hub_48.svg', 'Hub_100px.svg', 'R2D2 4000.svg']);
  check(models.items.map((i) => i.name).join() === 'Hub,R2D2 4000,Switch 2960,Switch 3750' && models.variants === 2, `Modellnummern sind keine Größen: ${JSON.stringify(models)}`);
  check(own.name === 'meine symbole', `Name aus dem Archiv: ${own.name}`);
}

/* ---------- Mitgelieferte Sätze ---------- */

function sets() {
  const ICON_RE = /^(?:(ti|cb|kc|el|pi|af|rh|cs)-[a-z0-9]+(?:-[a-z0-9]+)*|cu-[a-z0-9]{6,12}-[a-z0-9]{1,6})$/; // wie lib/sanitize.js
  const dir = path.join(__dirname, '..', 'public', 'vendor', 'symbols');
  const client = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'symbol-files.js'), 'utf8');
  for (const set of ['cb', 'kc', 'el', 'pi', 'af', 'rh', 'cs']) {
    const m = new RegExp(`'${set}': '/vendor/symbols/([a-z]+-[0-9a-f]{8}\\.json)'`).exec(client);
    check(!!m, `Satz ${set} fehlt in public/js/symbol-files.js`);
    if (!m) continue;
    const data = JSON.parse(fs.readFileSync(path.join(dir, m[1]), 'utf8'));
    check(data.set === set && data.icons.length > 30, `Satz ${set}: ${data.icons.length} Symbole`);
    const names = new Set();
    for (const [name, group, , , vb, nodes] of data.icons) {
      check(ICON_RE.test(`${set}-${name}`) && `${set}-${name}`.length <= 40, `Satz ${set}: Name ${name}`);
      check(!names.has(name), `Satz ${set}: doppelt ${name}`);
      names.add(name);
      check(data.groups[group], `Satz ${set}: Gruppe fehlt bei ${name}`);
      check(vb.length === 4 && vb[2] > 0 && vb[3] > 0, `Satz ${set}: viewBox ${name}`);
      safe({ nodes }, `Satz ${set} ${name}`);
    }
    check(data.groups.every((g, i) => data.icons.some((ic) => ic[1] === i)), `Satz ${set}: leere Gruppe`);
    if (set === 'af') {
      // Jeder Stil enthält dieselben Motive, damit ein Netzplan bei einem Stil bleiben kann
      const per = data.groups.map((g, i) => data.icons.filter((ic) => ic[1] === i).length);
      check(per.length === 9 && per.slice(1).every((n) => n === 64), `Affinity: ${per}`);
      const drawn = (n) => (Array.isArray(n) ? (typeof n[0] === 'string' && !['g', 'defs'].includes(n[0]) ? 1 : 0) + n.slice(typeof n[0] === 'string' ? 2 : 0).reduce((a, k) => a + drawn(k), 0) : 0);
      check(data.icons.filter((ic) => ic[1] > 0).every((ic) => drawn(ic[5]) >= 2), 'Affinity: Rahmen fehlt');
      check(names.has('router') && names.has('firewall-round-red') && names.has('switch-square-gray'), 'Affinity: Kennungen');
    }
    if (set === 'rh') {
      check(data.icons.every((ic) => ic[2].de && ic[2].en), 'Red Hat: Name fehlt');
      check(!/"fill":"#|"stroke"/.test(JSON.stringify(data)), 'Red Hat: feste Farbe im Symbol');
    }
    if (set === 'cs') check(data.icons.length === 289 && names.has('router') && names.has('firewall') && data.icons.every((ic) => ic[2].de && ic[2].en), `Cisco: ${data.icons.length} Symbole`);
    if (set !== 'kc') continue;
    // Der ganze offizielle Satz, jedes Symbol mit seinem Kürzel im Bild
    check(names.size === 41 && names.has('vpa') && names.has('cluster-autoscaler'), `Kubernetes: ${names.size} Symbole`);
    const written = (n) => (typeof n === 'string' ? n : Array.isArray(n) ? n.slice(typeof n[0] === 'string' ? 1 : 0).map(written).join('') : '');
    for (const [name, , , , , nodes] of data.icons) check(/[a-z]/.test(written(nodes)), `Kubernetes: Kürzel fehlt bei ${name}`);
    check(!/"font-family":"(?!Arial, Helvetica, sans-serif")/.test(JSON.stringify(data)), 'Kubernetes: Schrift ohne Ersatz');
  }
}

(async () => {
  growth();
  await imports();
  await uploads();
  await scans();
  sets();
  if (failures) {
    console.error(`${failures} von ${checks} Prüfungen fehlgeschlagen`);
    process.exit(1);
  }
  console.log(`SVG-Prüfung: ${checks} Prüfungen bestanden`);
})();
