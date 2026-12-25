'use strict';
/*
 * Findet Namen, die ein Skript benutzt, aber an dieser Stelle weder festgelegt noch importiert hat, und Importe,
 * die das Zielmodul gar nicht anbietet. node --check sieht beides nicht: Der Fehler käme erst beim Benutzen im Browser.
 * Ohne Datei prüft es auch, was sonst beim Einrichten auseinanderläuft: Version in deploy/ und Umgebungsvariablen in docker-compose.yml.
 * Aufruf: npm run check:names [Datei …]
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const acorn = require('acorn');
const walk = require('acorn-walk');

const ROOT = path.join(__dirname, '..');
// Ausdrücklich genannt, damit z. B. ein vergessener Import namens „name“ oder „status“ nicht als window.name durchgeht
const BROWSER = `window self document location history navigator screen localStorage sessionStorage indexedDB caches crypto performance console
  fetch XMLHttpRequest Request Response Headers URL URLSearchParams FormData Blob File FileReader AbortController AbortSignal EventSource WebSocket BroadcastChannel Worker
  setTimeout clearTimeout setInterval clearInterval queueMicrotask structuredClone requestAnimationFrame cancelAnimationFrame requestIdleCallback
  addEventListener removeEventListener dispatchEvent Event CustomEvent MouseEvent PointerEvent KeyboardEvent InputEvent WheelEvent TouchEvent
  ClipboardEvent CompositionEvent DragEvent HashChangeEvent DataTransfer ClipboardItem EventTarget Node NodeFilter Element HTMLElement SVGElement Text Range
  HTMLInputElement HTMLTextAreaElement HTMLSelectElement HTMLCanvasElement HTMLImageElement DOMParser XMLSerializer DOMMatrix DOMPoint DOMRect
  Image ImageData Audio Path2D OffscreenCanvas createImageBitmap MediaRecorder MediaStream AudioContext FontFace Notification CSS
  MutationObserver ResizeObserver IntersectionObserver getComputedStyle getSelection matchMedia innerWidth innerHeight devicePixelRatio
  scrollX scrollY scrollTo alert confirm prompt atob btoa TextEncoder TextDecoder CompressionStream DecompressionStream ReadableStream
  clients skipWaiting`.split(/\s+/);
const LANGUAGE = [...vm.runInNewContext('Object.getOwnPropertyNames(globalThis)'), 'arguments'].filter((n) => n !== 'console');
const NODE = [...Object.getOwnPropertyNames(globalThis), 'require', 'module', 'exports', '__dirname', '__filename'];
const GLOBALS = {
  browser: new Set([...LANGUAGE, ...BROWSER]),
  server: new Set([...LANGUAGE, ...NODE]),
  // Prüfskripte enthalten Abschnitte, die im Browser laufen (page.evaluate)
  scripts: new Set([...LANGUAGE, ...NODE, ...BROWSER]),
};

const isFn = (n) => /Function/.test(n.type);
const isScope = (n) => isFn(n) || ['Program', 'BlockStatement', 'StaticBlock', 'ForStatement', 'ForInStatement', 'ForOfStatement', 'SwitchStatement', 'CatchClause', 'ClassExpression'].includes(n.type);

// Alle Namen eines Musters: a, { b, c: d = 1 }, [e, ...f]
function names(p) {
  if (!p) return [];
  if (p.type === 'Identifier') return [p.name];
  if (p.type === 'ObjectPattern') return p.properties.flatMap((x) => names(x.value || x.argument));
  if (p.type === 'ArrayPattern') return p.elements.flatMap(names);
  if (p.type === 'AssignmentPattern') return names(p.left);
  if (p.type === 'RestElement') return names(p.argument);
  return [];
}

function unknownNames(ast, globals) {
  const scopes = new Map();
  const add = (scope, list) => {
    if (!scopes.has(scope)) scopes.set(scope, new Set());
    for (const n of list) scopes.get(scope).add(n);
  };
  const guarded = new Set(); // typeof x: fragt ausdrücklich, ob es x gibt
  walk.fullAncestor(ast, (n, _, anc) => {
    const outer = anc.slice(0, -1).reverse();
    const near = outer.find(isScope);
    if (n.type === 'VariableDeclaration') {
      const home = n.kind === 'var' ? outer.find((x) => isFn(x) || x.type === 'Program') : near;
      for (const d of n.declarations) add(home, names(d.id));
    } else if (isFn(n)) {
      add(n, n.params.flatMap(names));
      if (n.id) add(n.type === 'FunctionDeclaration' ? near : n, [n.id.name]);
    } else if (n.type === 'ClassDeclaration') add(near, names(n.id));
    else if (n.type === 'ClassExpression') add(n, names(n.id));
    else if (n.type === 'CatchClause') add(n, names(n.param));
    else if (n.type === 'ImportDeclaration') add(ast, n.specifiers.map((s) => s.local.name));
    else if (n.type === 'UnaryExpression' && n.operator === 'typeof' && n.argument.type === 'Identifier') guarded.add(n.argument.name);
  });
  if (guarded.has('module')) guarded.add('require'); // gemeinsam mit dem Server genutzte Skripte
  const found = new Map();
  walk.fullAncestor(ast, (n, _, anc) => {
    if (n.type !== 'Identifier' || globals.has(n.name) || guarded.has(n.name) || found.has(n.name)) return;
    if (!anc.some((a) => scopes.get(a)?.has(n.name))) found.set(n.name, n.loc.start.line);
  });
  return found;
}

const cache = new Map();
function parse(file) {
  if (!cache.has(file)) {
    const module = file.startsWith(path.join(ROOT, 'public', 'js') + path.sep) || file.endsWith('.mjs');
    cache.set(file, acorn.parse(fs.readFileSync(file, 'utf8'), { ecmaVersion: 'latest', sourceType: module ? 'module' : 'script', allowHashBang: true, allowReturnOutsideFunction: !module, locations: true }));
  }
  return cache.get(file);
}

// Exportierte Namen eines Moduls; null, wenn es alles eines anderen weiterreicht
function exportsOf(file) {
  const out = new Set();
  for (const n of parse(file).body) {
    if (n.type === 'ExportAllDeclaration' && !n.exported) return null;
    if (n.type === 'ExportAllDeclaration') out.add(n.exported.name);
    if (n.type === 'ExportDefaultDeclaration') out.add('default');
    if (n.type !== 'ExportNamedDeclaration') continue;
    for (const s of n.specifiers) out.add(s.exported.name);
    if (n.declaration) for (const x of n.declaration.declarations ? n.declaration.declarations.flatMap((d) => names(d.id)) : names(n.declaration.id)) out.add(x);
  }
  return out;
}

const list = (dir) =>
  fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(path.join(dir, e.name)) : /\.m?js$/.test(e.name) ? [path.join(dir, e.name)] : []));
const files = process.argv.length > 2 ? process.argv.slice(2).map((f) => path.relative(ROOT, path.resolve(f))) : ['server.js', path.join('public', 'sw.js'), ...list(path.join('public', 'js')), ...list('lib'), ...list('scripts')];

let bad = 0;
const report = (f, line, text) => {
  console.error(`${f}:${line}: ${text}`);
  bad++;
};
for (const f of files) {
  const file = path.join(ROOT, f);
  const ast = parse(file);
  const kind = f.startsWith('public' + path.sep) ? 'browser' : f.startsWith('scripts' + path.sep) ? 'scripts' : 'server';
  for (const [name, line] of unknownNames(ast, GLOBALS[kind])) report(f, line, `${name} ist hier nicht festgelegt oder importiert`);
  for (const n of ast.body) {
    if (!['ImportDeclaration', 'ExportNamedDeclaration'].includes(n.type) || !n.source?.value.startsWith('.')) continue;
    const target = path.resolve(path.dirname(file), n.source.value);
    if (!fs.existsSync(target)) {
      report(f, n.loc.start.line, `${n.source.value} gibt es nicht`);
      continue;
    }
    const offered = exportsOf(target);
    for (const s of n.specifiers) {
      const want = s.type === 'ImportDefaultSpecifier' ? 'default' : s.type === 'ImportNamespaceSpecifier' ? null : (s.imported || s.local).name;
      if (offered && want && !offered.has(want)) report(f, s.loc.start.line, `${want} wird von ${n.source.value} nicht exportiert`);
    }
  }
}
if (process.argv.length <= 2) {
  const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8'), { version } = JSON.parse(text('package.json'));
  for (const [f, re] of [['deploy/kubernetes/kustomization.yaml', /newTag: "?([\w.-]+)/g], ['deploy/helm/vibeboard/Chart.yaml', /appVersion: "?([\w.-]+)/g], ['deploy/kubernetes/README.md', /vibeboard:(\d[\w.-]*)/g], ['deploy/helm/README.md', /vibeboard:(\d[\w.-]*)/g]]) {
    const all = [...text(f).matchAll(re)];
    if (!all.length) report(f, 1, 'nennt keine Version');
    for (const m of all) if (m[1] !== version) report(f, text(f).slice(0, m.index).split('\n').length, `Version ${m[1]}, in package.json steht ${version}`);
  }
  // Dokumentierte Variablen, die der Server liest: Compose reicht nur weiter, was dort steht. Ausgenommen ist, was im Container feststeht.
  const FIXED = new Set(['HOST', 'DATABASE_URL', 'DATA_DIR', 'BACKUP_DIR', 'KRB5_KTNAME']);
  const compose = text('docker-compose.yml'), code = ['server.js', ...list('lib')].map(text).join('\n');
  // Leer heißt hier „kein Scanner“. Mit `:-` setzte Compose auch dann den Standardwert ein.
  if (!compose.includes('${CLAMAV_HOST-')) report('docker-compose.yml', 1, 'CLAMAV_HOST muss sich leer setzen lassen (${CLAMAV_HOST-…} ohne Doppelpunkt)');
  text('README.md').split('\n').forEach((row, i) => {
    for (const [, name] of (/^\| `[A-Z]/.test(row) ? row.split(' | ')[0] : '').matchAll(/`([A-Z][A-Z0-9_]+)`/g)) {
      if (!FIXED.has(name) && code.includes(`process.env.${name}`) && !compose.includes(`\${${name}`)) report('README.md', i + 1, `${name} fehlt in docker-compose.yml`);
    }
  });
  // Die Tabellen der Umgebungsvariablen nennen in allen vier Sprachen dieselben
  const vars = (f) => new Set(text(f).split('\n').filter((row) => /^\| `[A-Z]/.test(row)).flatMap((row) => [...row.split(' | ')[0].matchAll(/`([A-Z][A-Z0-9_]+)`/g)].map((m) => m[1])));
  const wanted = vars('README.md');
  for (const f of ['README.de.md', 'README.es.md', 'README.fr.md']) {
    const got = vars(f);
    for (const v of wanted) if (!got.has(v)) report(f, 1, `Umgebungsvariable ${v} fehlt`);
    for (const v of got) if (!wanted.has(v)) report(f, 1, `Umgebungsvariable ${v} fehlt in README.md`);
  }
  // Kennungen von Anforderungen gibt es nur einmal
  const ids = new Map(), dir = 'docs/anforderungen';
  for (const f of fs.readdirSync(path.join(ROOT, dir)).filter((x) => x.endsWith('.md'))) {
    for (const [, id] of text(`${dir}/${f}`).matchAll(/^### (REQ-[A-Z]+-\d+)/gm)) {
      if (ids.has(id)) report(`${dir}/${f}`, 1, `${id} steht schon in ${ids.get(id)}`);
      ids.set(id, f);
    }
  }
}
if (bad) process.exit(1);
console.log(`Namensprüfung: ${files.length} Dateien, alle Namen festgelegt oder importiert`);
