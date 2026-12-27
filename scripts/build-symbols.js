#!/usr/bin/env node
'use strict';
/*
 * Erzeugt die mitgelieferten Fachsymbolsätze unter public/vendor/symbols/ und die Liste der Dateien in public/js/symbol-files.js.
 * Das Ergebnis liegt im Repo, im Betrieb läuft dieses Skript nicht.
 *
 *   node scripts/build-symbols.js --carbon <Ordner> --kubernetes <Ordner> --affinity <Ordner> --redhat <Ordner> --cisco <Ordner>
 *
 * Quellen (nur zum Bauen, nicht im Repo):
 *   --carbon      entpacktes npm-Paket @carbon/icons (npm pack @carbon/icons; tar xzf …), Apache-2.0
 *   --kubernetes  Ordner icons/ aus https://github.com/kubernetes/community, Apache-2.0 oder CC-BY-4.0
 *   --affinity    https://github.com/ecceman/affinity, Unlicense (gemeinfrei)
 *   --redhat      https://github.com/RedHat-UX/red-hat-icons, Zeichnungen CC-BY-4.0
 *   --cisco       Zielordner von scripts/convert-cisco.sh (Cisco Network Topology Icons, unverändert frei nutzbar)
 * Ohne Angabe bleibt die vorhandene Datei des Satzes stehen. Elektro- und Verfahrenstechnik (scripts/symbols/) sind selbst gezeichnet.
 *
 * Aufbau einer Datei: { set, version, mode, groups: [[Kennung, {de, en, es, fr}] …], icons: [[Name, Gruppe, Bezeichnung, Stichwörter, viewBox, Knoten] …] }
 * Bezeichnung: {de, en, es, fr} oder ein englischer Text. Knoten: siehe lib/svg-clean.js.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { cleanSvg } = require('../lib/svg-clean');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'public', 'vendor', 'symbols');
const CLIENT = path.join(ROOT, 'public', 'js', 'symbol-files.js');
const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/; // Gleiche Prüfung in lib/sanitize.js, höchstens 37 Zeichen nach dem Präfix

const arg = (name) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? path.resolve(process.argv[i + 1]) : null;
};

const L = (de, en, es, fr) => ({ de, en, es, fr });

/* ---------------- IBM Carbon ---------------- */

// Unterkategorien des Satzes, die zu IT und Technik gehören. Der Rest (Wetter, Reisen, Medizin, Formatierung) steckt schon in den Allgemeinen Symbolen.
const CARBON_GROUPS = [
  ['ai', L('KI und maschinelles Lernen', 'AI and machine learning', 'IA y aprendizaje automático', 'IA et apprentissage automatique'), ['AI']],
  ['cloud', L('Cloud und Infrastruktur', 'Cloud and infrastructure', 'Nube e infraestructura', 'Cloud et infrastructure'), ['App catalogue', 'Systems']],
  ['data', L('Daten und Analyse', 'Data and analytics', 'Datos y análisis', 'Données et analyse'), ['Data']],
  ['security', L('Sicherheit', 'Security', 'Seguridad', 'Sécurité'), []],
  ['dev', L('Entwicklung und Betrieb', 'Development and operations', 'Desarrollo y operaciones', 'Développement et exploitation'), ['Operations']],
  ['devices', L('Geräte und Technik', 'Devices and technology', 'Dispositivos y tecnología', 'Appareils et technologie'), ['Technology', 'Instruments']],
  ['files', L('Dateien und Ordner', 'Files and folders', 'Archivos y carpetas', 'Fichiers et dossiers'), ['File']],
  ['business', L('Finanzen und Business', 'Finance and business', 'Finanzas y negocios', 'Finance et affaires'), ['Commerce']],
  ['ui', L('Bedienelemente', 'User interface and controls', 'Interfaz y controles', 'Interface et commandes'), ['Controls', 'Toggle', 'Navigation']],
  ['status', L('Status und Hinweise', 'Status and alerts', 'Estado y avisos', 'État et alertes'), ['Status']],
  ['people', L('Personen und Rollen', 'People and roles', 'Personas y roles', 'Personnes et rôles'), ['User']],
];
const SECURITY = /(^|-)(security|secure|lock|locked|unlocked|password|encrypt|encryption|encrypted|decrypt|firewall|shield|fingerprint|identity|key|keys|certificate|vulnerability|threat|bastion|privacy|vpn|data-diode|code-signing|policy|access|credentials|hsm|virus|malware|spy|hacker|incognito|two-factor|2fa|token|cyber)(-|$)/;
// Produkte und Marken: IBM, Partner, Datenbanken mit Herstellernamen, Großrechner-Begriffe, Logos
const CARBON_OUT = /(^|-)(ibm|watson|watsonx|logo|carbon|red-hat|redhat|openshift|cics|cicsplex|db2|zos|z|ims|cobol|qiskit|maximo|instana|turbonomic|aspera|cloudant|datastage|datastax|enterprisedb|enterprise-db2|mongodb|postgresql|redis|rabbit|etcd|elastic|airplay|bluetooth|kubernetes|cloud-foundry|cloud-satellite|sap|java|spss|cognos|power-vs|bsam|qsam|zedc|granite|mq|elo|sterling|webmethods|streamsets|databand|bluemix|softlayer|apple|android|windows|linux|ubuntu|python|github|gitlab|slack|twitter|youtube|z-system|zsystems|sysplex|coupling-facility|dfsort|wazi|launchpad|lpar|vsam|jcl)(-|$)/i;

function carbonName(raw) {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function buildCarbon(dir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  if (pkg.name !== '@carbon/icons' || pkg.license !== 'Apache-2.0') throw new Error(`Carbon: Paket ${pkg.name} mit Lizenz ${pkg.license}, erwartet @carbon/icons mit Apache-2.0`);
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'metadata.json'), 'utf8'));
  const subOf = new Map();
  for (const c of meta.categories) for (const s of c.subcategories) for (const m of s.members) if (!subOf.has(m)) subOf.set(m, s.name);
  const groupOf = new Map(CARBON_GROUPS.flatMap(([id, , subs]) => subs.map((s) => [s, id])));
  const ids = CARBON_GROUPS.map(([id]) => id);
  const icons = [], seen = new Set();
  for (const ic of meta.icons) {
    if (ic.deprecated || CARBON_OUT.test(ic.name) || CARBON_OUT.test(ic.friendlyName || '')) continue;
    const sub = subOf.get(ic.name);
    const name = carbonName(ic.name);
    let group = SECURITY.test(name) ? 'security' : groupOf.get(sub);
    if (!group || seen.has(name) || !NAME_RE.test(name) || name.length > 37) continue;
    const asset = ic.assets.find((a) => a.size === 32) || ic.assets[ic.assets.length - 1];
    const file = path.join(dir, 'svg', asset.filepath);
    if (!fs.existsSync(file)) continue;
    const svg = cleanSvg(fs.readFileSync(file, 'utf8'), 'cb-' + name);
    // Unsichtbare Hilfsflächen (transparentes Rechteck, ausgesparte Innenflächen) fallen weg
    svg.nodes = dropInvisible(svg.nodes);
    if (!svg.nodes.length) continue;
    seen.add(name);
    const words = [...new Set((ic.aliases || []).join(' ').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w && !name.split('-').includes(w)))].join(' ');
    icons.push([name, ids.indexOf(group), ic.friendlyName || name, words, svg.vb, stripIds(svg.nodes)]);
  }
  icons.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return { set: 'cb', version: pkg.version, mode: 'fill', groups: CARBON_GROUPS.map(([id, names]) => [id, names]), icons };
}

function dropInvisible(nodes) {
  return nodes.filter((n) => typeof n === 'string' || !(n[1].fill === 'none' && !n[1].stroke)).map((n) => (typeof n === 'string' ? n : [n[0], n[1], ...dropInvisible(n.slice(2))]))
    .filter((n) => typeof n === 'string' || n[0] !== 'g' || n.length > 2);
}

// Kennungen ohne Verweis darauf sind nur Ballast
function stripIds(nodes) {
  const used = new Set(JSON.stringify(nodes).match(/#[a-z0-9-]+/g) || []);
  const walk = (list) => list.map((n) => {
    if (typeof n === 'string') return n;
    const [tag, attrs, ...kids] = n;
    if (attrs.id && !used.has('#' + attrs.id)) delete attrs.id;
    return [tag, attrs, ...walk(kids)];
  });
  return walk(nodes);
}

/* ---------------- Kubernetes ---------------- */

const K8S = [
  // Datei, Kennung, Bezeichnung (de), Bezeichnung (en), Gruppe, Stichwörter
  ['control_plane_components/labeled/api', 'api-server', 'API-Server', 'API server', 'control', 'kube apiserver steuerung'],
  ['control_plane_components/labeled/c-c-m', 'cloud-controller-manager', 'Cloud Controller Manager', 'Cloud controller manager', 'control', 'ccm'],
  ['control_plane_components/labeled/c-m', 'controller-manager', 'Controller Manager', 'Controller manager', 'control', 'kube controller cm'],
  ['control_plane_components/labeled/k-proxy', 'kube-proxy', 'kube-proxy', 'kube-proxy', 'control', 'proxy netzwerk network'],
  ['control_plane_components/labeled/kubelet', 'kubelet', 'Kubelet', 'Kubelet', 'control', 'agent knoten node'],
  ['control_plane_components/labeled/sched', 'scheduler', 'Scheduler', 'Scheduler', 'control', 'planer kube'],
  ['infrastructure_components/labeled/control-plane', 'control-plane', 'Control Plane', 'Control plane', 'infra', 'master steuerungsebene'],
  ['infrastructure_components/labeled/node', 'node', 'Node', 'Node', 'infra', 'knoten worker'],
  ['infrastructure_components/labeled/etcd', 'etcd', 'etcd', 'etcd', 'infra', 'schlüssel wert speicher key value store'],
  ['infrastructure_components/labeled/ca', 'cluster-autoscaler', 'Cluster Autoscaler', 'Cluster autoscaler', 'infra', 'ca skalierung autoscaling'],
  ['resources/labeled/pod', 'pod', 'Pod', 'Pod', 'workload', 'container'],
  ['resources/labeled/deploy', 'deployment', 'Deployment', 'Deployment', 'workload', 'deploy bereitstellung'],
  ['resources/labeled/rs', 'replicaset', 'ReplicaSet', 'ReplicaSet', 'workload', 'rs replikat'],
  ['resources/labeled/sts', 'statefulset', 'StatefulSet', 'StatefulSet', 'workload', 'sts zustand'],
  ['resources/labeled/ds', 'daemonset', 'DaemonSet', 'DaemonSet', 'workload', 'ds dienst jeder knoten'],
  ['resources/labeled/job', 'job', 'Job', 'Job', 'workload', 'auftrag'],
  ['resources/labeled/cronjob', 'cronjob', 'CronJob', 'CronJob', 'workload', 'zeitplan cron'],
  ['resources/labeled/hpa', 'hpa', 'Horizontal Pod Autoscaler', 'Horizontal pod autoscaler', 'workload', 'hpa skalierung autoscaling'],
  ['resources/labeled/vpa', 'vpa', 'Vertical Pod Autoscaler', 'Vertical pod autoscaler', 'workload', 'vpa skalierung autoscaling'],
  ['resources/labeled/svc', 'service', 'Service', 'Service', 'network', 'svc dienst'],
  ['resources/labeled/ing', 'ingress', 'Ingress', 'Ingress', 'network', 'ing eingang'],
  ['resources/labeled/ep', 'endpoints', 'Endpoints', 'Endpoints', 'network', 'ep endpunkte'],
  ['resources/labeled/netpol', 'network-policy', 'Network Policy', 'Network policy', 'network', 'netpol netzwerkrichtlinie'],
  ['resources/labeled/vol', 'volume', 'Volume', 'Volume', 'storage', 'vol speicher'],
  ['resources/labeled/pv', 'persistent-volume', 'Persistent Volume', 'Persistent volume', 'storage', 'pv speicher'],
  ['resources/labeled/pvc', 'persistent-volume-claim', 'Persistent Volume Claim', 'Persistent volume claim', 'storage', 'pvc speicher'],
  ['resources/labeled/sc', 'storage-class', 'Storage Class', 'Storage class', 'storage', 'sc speicherklasse'],
  ['resources/labeled/cm', 'configmap', 'ConfigMap', 'ConfigMap', 'config', 'cm konfiguration'],
  ['resources/labeled/secret', 'secret', 'Secret', 'Secret', 'config', 'geheimnis kennwort'],
  ['resources/labeled/ns', 'namespace', 'Namespace', 'Namespace', 'config', 'ns namensraum'],
  ['resources/labeled/quota', 'resource-quota', 'Resource Quota', 'Resource quota', 'config', 'quota kontingent'],
  ['resources/labeled/limits', 'limit-range', 'Limit Range', 'Limit range', 'config', 'limits grenzen'],
  ['resources/labeled/crd', 'custom-resource-definition', 'Custom Resource Definition', 'Custom resource definition', 'config', 'crd erweiterung'],
  ['resources/labeled/user', 'user', 'User', 'User', 'access', 'benutzer person'],
  ['resources/labeled/group', 'group', 'Group', 'Group', 'access', 'gruppe'],
  ['resources/labeled/sa', 'service-account', 'Service Account', 'Service account', 'access', 'sa dienstkonto'],
  ['resources/labeled/role', 'role', 'Role', 'Role', 'access', 'rolle rbac'],
  ['resources/labeled/c-role', 'cluster-role', 'ClusterRole', 'ClusterRole', 'access', 'clusterrolle rbac'],
  ['resources/labeled/rb', 'role-binding', 'RoleBinding', 'RoleBinding', 'access', 'rb rollenbindung rbac'],
  ['resources/labeled/crb', 'cluster-role-binding', 'ClusterRoleBinding', 'ClusterRoleBinding', 'access', 'crb rbac'],
  ['resources/labeled/psp', 'pod-security-policy', 'Pod Security Policy', 'Pod security policy', 'access', 'psp sicherheit'],
];
const K8S_GROUPS = [
  ['control', L('Steuerungsebene', 'Control plane', 'Plano de control', 'Plan de contrôle')],
  ['infra', L('Infrastruktur', 'Infrastructure', 'Infraestructura', 'Infrastructure')],
  ['workload', L('Workloads', 'Workloads', 'Cargas de trabajo', 'Charges de travail')],
  ['network', L('Netzwerk', 'Networking', 'Red', 'Réseau')],
  ['storage', L('Speicher', 'Storage', 'Almacenamiento', 'Stockage')],
  ['config', L('Konfiguration', 'Configuration', 'Configuración', 'Configuration')],
  ['access', L('Zugriff und Rechte', 'Access control', 'Control de acceso', 'Contrôle d’accès')],
];

// Das Original nennt nur Arial. Fehlt sie auf dem Rechner, erschiene das Kürzel sonst mit Serifen.
const withFallback = (n) => {
  if (Array.isArray(n)) return n.map(withFallback);
  if (!n || typeof n !== 'object') return n;
  return 'font-family' in n ? { ...n, 'font-family': 'Arial, Helvetica, sans-serif' } : n;
};

function buildKubernetes(dir) {
  const readme = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
  if (!/licensed under a choice of either Apache-2\.0\s+or CC-BY-4\.0/.test(readme)) throw new Error('Kubernetes: Lizenzhinweis im README nicht gefunden');
  const ids = K8S_GROUPS.map(([id]) => id);
  const icons = K8S.map(([file, name, de, en, group, words]) => {
    const svg = cleanSvg(fs.readFileSync(path.join(dir, 'svg', file + '.svg'), 'utf8'), 'kc-' + name);
    return [name, ids.indexOf(group), L(de, en, en, en), words, svg.vb, withFallback(stripIds(svg.nodes))];
  });
  return { set: 'kc', version: '', mode: 'color', groups: K8S_GROUPS, icons };
}

/* ---------------- Affinity ---------------- */

// Untergruppen sind die Stile der Quelle: In einem Netzplan bleibt man bei einem Stil. Kennung, Ordner, Bezeichnung.
const COLORS = [
  ['blue', L('blau', 'blue', 'azul', 'bleu')], ['gray', L('grau', 'gray', 'gris', 'gris')], ['green', L('grün', 'green', 'verde', 'vert')], ['red', L('rot', 'red', 'rojo', 'rouge')],
];
const FRAMES = [['round', 'circle', L('Rund', 'Round', 'Redondo', 'Rond')], ['square', 'square', L('Eckig', 'Square', 'Cuadrado', 'Carré')]];
const LANGS = ['de', 'en', 'es', 'fr'];
const each = (fn) => Object.fromEntries(LANGS.map((l) => [l, fn(l)]));
const AFFINITY_STYLES = [
  ['plain', 'naked', L('Ohne Rahmen', 'Without frame', 'Sin marco', 'Sans cadre')],
  ...FRAMES.flatMap(([shape, dir, sn]) => COLORS.map(([color, cn]) => [`${shape}-${color}`, `${dir}/${color}`, each((l) => `${sn[l]}, ${cn[l]}`)])),
];

// Die Quelle zeichnet Kreise und runde Ecken mit tausenden Punkten. Was keine 0,04 von 300 Einheiten abweicht (auf dem Board
// ein Hundertstel Pixel), braucht keinen eigenen Punkt: Ramer-Douglas-Peucker über zusammenhängende gerade Stücke.
const TOLERANCE = 0.04;
function thinLine(pts) {
  const keep = new Set([0, pts.length - 1]), todo = [[0, pts.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop(), [ax, ay] = pts[a], dx = pts[b][0] - ax, dy = pts[b][1] - ay, len2 = dx * dx + dy * dy;
    let far = -1, max = TOLERANCE;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0] - ax, py = pts[i][1] - ay, t = len2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / len2)) : 0;
      const d = Math.hypot(px - t * dx, py - t * dy);
      if (d > max) [far, max] = [i, d];
    }
    if (far > 0) {
      keep.add(far);
      todo.push([a, far], [far, b]);
    }
  }
  return pts.filter((_, i) => keep.has(i));
}
function thinPath(d) {
  const cmds = d.match(/[A-Za-z][^A-Za-z]*/g) || [];
  if (cmds.some((c) => !/^[MLCZ]/.test(c))) return d; // nur absolute Befehle, alles andere bleibt, wie es ist
  let out = '', at = null, run = [];
  const flush = () => {
    if (run.length > 1) out += thinLine(run).slice(1).map((p) => 'L' + p.join(',')).join('');
    run = [];
  };
  for (const c of cmds) {
    const n = (c.slice(1).match(/-?[\d.]+/g) || []).map(Number);
    if (c[0] === 'L') {
      if (!run.length) run = [at];
      for (let i = 0; i < n.length; i += 2) run.push([n[i], n[i + 1]]);
    } else {
      flush();
      out += c.trim();
    }
    if (n.length) at = n.slice(-2);
  }
  flush();
  return out;
}
const thin = (nodes) => nodes.map((n) => (typeof n === 'string' ? n : [n[0], n[1].d ? { ...n[1], d: thinPath(n[1].d) } : n[1], ...thin(n.slice(2))]));

function buildAffinity(dir) {
  if (!/free and unencumbered software released into the public domain/.test(fs.readFileSync(path.join(dir, 'LICENSE'), 'utf8'))) throw new Error('Affinity: Unlicense nicht gefunden');
  const { MOTIFS, ALIAS } = require('./symbols/affinity-names');
  const icons = [];
  AFFINITY_STYLES.forEach(([style, folder, styleName], group) => {
    const seen = new Set();
    for (const f of fs.readdirSync(path.join(dir, 'svg', folder)).sort()) {
      // c_shield.svg ohne Farbe im Namen liegt doppelt im blauen Ordner
      if (!f.endsWith('.svg') || (folder === 'circle/blue' && f === 'c_shield.svg')) continue;
      const raw = f.slice(0, -4).replace(/^(c|sq)_/, '').replace(/_(blue|gray|green|red)$/, '');
      const motif = MOTIFS[ALIAS[raw] || raw];
      if (!motif) throw new Error(`Affinity: Motiv ohne Namen: ${folder}/${f}`);
      const [id, de, en, es, fr, words] = motif;
      const name = style === 'plain' ? id : `${id}-${style}`;
      if (seen.has(id) || !NAME_RE.test(name) || name.length > 37) throw new Error(`Affinity: Kennung ${name}`);
      seen.add(id);
      const label = L(de, en, es, fr);
      const svg = cleanSvg(fs.readFileSync(path.join(dir, 'svg', folder, f), 'utf8'), 'af-' + name);
      icons.push([name, group, style === 'plain' ? label : each((l) => `${label[l]} (${styleName[l].toLowerCase()})`), words, svg.vb, stripIds(thin(dropInvisible(svg.nodes)))]);
    }
  });
  return { set: 'af', version: '', mode: 'color', groups: AFFINITY_STYLES.map(([id, , names]) => [id, names]), icons };
}

/* ---------------- Red Hat ---------------- */

// Gruppen nach den Abschnitten der Quelle (metadata/standard.yaml)
const REDHAT_GROUPS = [
  ['software', L('Software und Technologien', 'Software and technologies', 'Software y tecnologías', 'Logiciels et technologies'), 'Software and technologies'],
  ['ai', L('Künstliche Intelligenz', 'Artificial intelligence', 'Inteligencia artificial', 'Intelligence artificielle'), ''],
  ['hardware', L('Hardware', 'Hardware', 'Hardware', 'Matériel'), 'Hardware'],
  ['diagrams', L('Diagramme und Kennzahlen', 'Diagrams, graphs and metrics', 'Diagramas, gráficos y métricas', 'Diagrammes, graphiques et indicateurs'), 'Diagrams, graphs, and metrics'],
  ['people', L('Personen und Zielgruppen', 'People and audiences', 'Personas y públicos', 'Personnes et publics'), 'People and audiences'],
  ['buildings', L('Gebäude und Branchen', 'Buildings and industries', 'Edificios y sectores', 'Bâtiments et secteurs'), 'Buildings and industries'],
  ['office', L('Büro und Arbeit', 'Office and work', 'Oficina y trabajo', 'Bureau et travail'), 'Office and work'],
  ['media', L('Medien und Dokumente', 'Media and documents', 'Medios y documentos', 'Médias et documents'), 'Media and documents'],
  ['finance', L('Währung und Finanzen', 'Currency and finance', 'Moneda y finanzas', 'Monnaie et finance'), 'Currency and finance'],
  ['objects', L('Gegenstände', 'Objects', 'Objetos', 'Objets'), 'Objects'],
  ['signs', L('Formen und Schilder', 'Shapes and signage', 'Formas y señales', 'Formes et signalétique'), 'Shapes and signage'],
  ['transport', L('Verkehr', 'Transportation', 'Transporte', 'Transport'), 'Transportation'],
  ['science', L('Wissenschaft und Natur', 'Science and nature', 'Ciencia y naturaleza', 'Science et nature'), 'Science and nature'],
  ['food', L('Essen und Trinken', 'Food and drink', 'Comida y bebida', 'Aliments et boissons'), 'Food and drink'],
  ['harvey', L('Harvey Balls (Füllstände)', 'Harvey balls', 'Harvey balls (niveles)', 'Harvey balls (niveaux)'), 'Harvey Balls'],
];
// Der Abschnitt „Miscellaneous“ der Quelle mischt alles Neue. Hier steht, wohin es inhaltlich gehört, der Rest sind Gegenstände.
const REDHAT_MOVED = {
  'assurance-sovereignty': 'software', 'operational-sovereignty': 'software', 'technical-sovereignty': 'software', 'sovereign-cloud': 'software', 'backup-recovery': 'software', 'call-to-action': 'software', hub: 'software',
  'mcp-server': 'ai', 'model-context-protocol': 'ai', 'develop-and-train': 'ai', agentic: 'ai', bat: 'science', 'palm-tree': 'science',
  atm: 'finance', 'stock-market-up': 'finance', 'stock-market-down': 'finance', 'blood-drive': 'science',
};
// Zeichnungsgleich oder nur eine andere Schreibweise eines übernommenen Symbols
const REDHAT_SAME = new Set(['ai-ml', 'deployed-model', 'cio-itdm']);
const REDHAT_CAPS = /\b(api|ai|mcp|gpu|ddr|usb|it|cio|ceo|atm|aed|rv|5g|devops|wifi)\b/g;
const REDHAT_CAPS_START = /^(api|ai|mcp|gpu|ddr|usb|it|cio|ceo|atm|rv|5g|devops|wifi)\b/i;
const capital = (w) => ({ devops: 'DevOps', wifi: 'Wi-Fi' })[w] || w.toUpperCase();

function buildRedhat(dir) {
  if (!/^Creative Commons Attribution 4\.0 International/.test(fs.readFileSync(path.join(dir, 'LICENSE_ICONS.md'), 'utf8'))) throw new Error('Red Hat: Lizenz CC-BY-4.0 der Zeichnungen nicht gefunden');
  const names = require('./symbols/redhat-names');
  const ids = REDHAT_GROUPS.map(([id]) => id);
  const icons = [];
  let section = '', cur = null, meta = false;
  const all = [];
  for (const line of fs.readFileSync(path.join(dir, 'metadata', 'standard.yaml'), 'utf8').split('\n')) {
    const head = /^\s*# ── (.*?) ─/.exec(line), icon = /^\s*icon: (\S+)/.exec(line), word = /^\s*- (.+)$/.exec(line);
    if (head) section = head[1];
    else if (icon) all.push((cur = { name: icon[1], section, words: [], old: false }));
    else if (/^\s*deprecated: true/.test(line)) cur.old = true;
    else if (/^\s*[a-z_]+:/.test(line)) meta = /accepted_metaphors:/.test(line);
    else if (word && meta && cur && !/^name:/.test(word[1])) cur.words.push(word[1]);
    if (/^\s*- name:/.test(line)) meta = false;
  }
  for (const { name, section: from, words, old } of all) {
    if (old || REDHAT_SAME.has(name)) continue;
    const de = names[name];
    if (!de) throw new Error(`Red Hat: deutscher Name fehlt für ${name}`);
    if (!NAME_RE.test(name) || name.length > 37) throw new Error(`Red Hat: ungültige Kennung ${name}`);
    const group = REDHAT_MOVED[name] || (name.startsWith('ai-') ? 'ai' : REDHAT_GROUPS.find(([, , s]) => s === from)?.[0]) || (/^Miscellaneous/.test(from) ? 'objects' : null);
    if (!group) throw new Error(`Red Hat: Abschnitt „${from}“ hat keine Gruppe`);
    const plain = name.replace(/^objects-/, '').replace(/-a$/, '').replace(/-/g, ' ').replace(/^(harvey ball \d+)$/, '$1 %');
    const en = (plain[0].toUpperCase() + plain.slice(1)).replace(REDHAT_CAPS_START, (w) => capital(w.toLowerCase())).replace(REDHAT_CAPS, capital);
    // Der Firmenname in den Stichwörtern beschreibt deren Schulungen, nicht das Bild
    const tags = [...new Set(`${de[1]} ${words.join(' ')}`.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !['red', 'hat', 'openshift', 'and', 'or', 'of', 'the', 'for', 'to', 'in', 'on', 'with'].includes(w)))].join(' ');
    const svg = cleanSvg(fs.readFileSync(path.join(dir, 'src', 'standard', name + '.svg'), 'utf8'), 'rh-' + name);
    icons.push([name, ids.indexOf(group), { de: de[0], en }, tags, svg.vb, stripIds(svg.nodes)]);
  }
  for (const name of Object.keys(names)) if (!icons.some((i) => i[0] === name)) throw new Error(`Red Hat: Name ohne Symbol: ${name}`);
  return { set: 'rh', version: JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version, mode: 'fill', groups: REDHAT_GROUPS.map(([id, n]) => [id, n]), icons };
}

/* ---------------- Cisco ---------------- */

const CISCO_GROUPS = [
  ['routers', L('Router', 'Routers', 'Routers', 'Routeurs')],
  ['switches', L('Switches und Hubs', 'Switches and hubs', 'Conmutadores y concentradores', 'Commutateurs et concentrateurs')],
  ['security', L('Sicherheit', 'Security', 'Seguridad', 'Sécurité')],
  ['wireless', L('WLAN und Funk', 'Wireless', 'Redes inalámbricas', 'Sans fil')],
  ['voice', L('Telefonie und Zusammenarbeit', 'Voice and collaboration', 'Telefonía y colaboración', 'Téléphonie et collaboration')],
  ['servers', L('Server und Speicher', 'Servers and storage', 'Servidores y almacenamiento', 'Serveurs et stockage')],
  ['content', L('Lastverteilung und Dienste', 'Load balancing and services', 'Balanceo de carga y servicios', 'Répartition de charge et services')],
  ['transport', L('WAN und Übertragung', 'WAN and transport', 'WAN y transporte', 'WAN et transport')],
  ['endpoints', L('Endgeräte', 'Endpoints', 'Dispositivos finales', 'Terminaux')],
  ['places', L('Gebäude, Personen und Fahrzeuge', 'Buildings, people and vehicles', 'Edificios, personas y vehículos', 'Bâtiments, personnes et véhicules')],
];

function buildCisco(dir) {
  const { SYMBOLS, SKIP } = require('./symbols/cisco-names');
  const ids = CISCO_GROUPS.map(([id]) => id);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4)).filter((f) => !SKIP.has(f));
  for (const f of files) if (!SYMBOLS[f]) throw new Error(`Cisco: Name fehlt für ${f}`);
  const seen = new Set();
  const icons = Object.entries(SYMBOLS).map(([file, { id, group, de, en, words }]) => {
    if (!NAME_RE.test(id) || id.length > 37 || seen.has(id) || !ids.includes(group)) throw new Error(`Cisco: Kennung oder Gruppe bei ${file}`);
    seen.add(id);
    const svg = cleanSvg(fs.readFileSync(path.join(dir, file + '.svg'), 'utf8'), 'cs-' + id);
    return [id, ids.indexOf(group), { de, en }, words, svg.vb, stripIds(svg.nodes)];
  });
  return { set: 'cs', version: '', mode: 'color', groups: CISCO_GROUPS, icons };
}

/* ---------------- Eigene Sätze ---------------- */

function buildOwn(set, file) {
  const src = require(file);
  const ids = src.groups.map(([id]) => id);
  const icons = src.symbols.map((s) => {
    if (!NAME_RE.test(s.id) || s.id.length > 37) throw new Error(`${set}: ungültige Kennung ${s.id}`);
    if (!ids.includes(s.group)) throw new Error(`${set}: unbekannte Gruppe bei ${s.id}`);
    // Auch die eigenen Zeichnungen laufen durch die Prüfung: Was dort nicht durchkommt, wäre ein Fehler in der Datei
    const markup = toSvg(s.vb, s.body);
    const clean = cleanSvg(markup, `${set}-${s.id}`);
    const tags = [...new Set(Object.values(s.tags || {}).join(' ').toLowerCase().split(/\s+/).filter(Boolean))].join(' ');
    return [s.id, ids.indexOf(s.group), s.names, tags, clean.vb, clean.nodes];
  });
  return { set, version: '', mode: 'stroke', groups: src.groups, icons };
}

const escAttr = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
function toSvg(vb, body) {
  const node = ([tag, attrs, ...kids]) => `<${tag}${Object.entries(attrs || {}).map(([k, v]) => ` ${k}="${escAttr(v)}"`).join('')}>${kids.map((k) => (typeof k === 'string' ? escAttr(k) : node(k))).join('')}</${tag}>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vb[0]} ${vb[1]}">${body.map(node).join('')}</svg>`;
}

/* ---------------- Schreiben ---------------- */

// Dateiname → Kürzel des Satzes
const FILES = { carbon: 'cb', kubernetes: 'kc', electrical: 'el', process: 'pi', affinity: 'af', redhat: 'rh', cisco: 'cs' };

function write(data) {
  const body = JSON.stringify(data);
  const hash = crypto.createHash('sha256').update(body).digest('hex').slice(0, 8);
  const base = Object.keys(FILES).find((name) => FILES[name] === data.set);
  for (const f of fs.readdirSync(OUT_DIR)) if (f.startsWith(base + '-') && f.endsWith('.json')) fs.unlinkSync(path.join(OUT_DIR, f));
  const file = `${base}-${hash}.json`;
  fs.writeFileSync(path.join(OUT_DIR, file), body);
  const gz = require('zlib').gzipSync(body, { level: 9 }).length;
  process.stdout.write(`${base}: ${data.icons.length} Symbole, ${(body.length / 1e6).toFixed(2)} MB, gepackt ${(gz / 1e6).toFixed(2)} MB\n`);
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const carbon = arg('carbon'), k8s = arg('kubernetes'), affinity = arg('affinity'), redhat = arg('redhat'), cisco = arg('cisco');
  if (carbon) {
    write(buildCarbon(carbon));
    fs.copyFileSync(path.join(carbon, 'LICENSE'), path.join(OUT_DIR, 'LICENSE-APACHE-2.0'));
  }
  if (k8s) write(buildKubernetes(k8s));
  if (affinity) {
    write(buildAffinity(affinity));
    fs.copyFileSync(path.join(affinity, 'LICENSE'), path.join(OUT_DIR, 'LICENSE-UNLICENSE'));
  }
  if (redhat) {
    write(buildRedhat(redhat));
    fs.copyFileSync(path.join(redhat, 'LICENSE_ICONS.md'), path.join(OUT_DIR, 'LICENSE-CC-BY-4.0'));
  }
  if (cisco) write(buildCisco(cisco));
  for (const [set, name] of [['el', 'electrical'], ['pi', 'process']]) {
    const file = path.join(__dirname, 'symbols', name + '.js');
    if (fs.existsSync(file)) write(buildOwn(set, file));
  }
  // Dateinamen für den Browser. Sie enthalten einen Prüfwert, damit Browser die Dateien dauerhaft behalten dürfen.
  const files = {};
  for (const f of fs.readdirSync(OUT_DIR).sort()) {
    const m = /^([a-z]+)-[0-9a-f]{8}\.json$/.exec(f);
    if (m && FILES[m[1]]) files[FILES[m[1]]] = '/vendor/symbols/' + f;
  }
  fs.writeFileSync(CLIENT, `// Erzeugt von scripts/build-symbols.js – nicht von Hand ändern\nexport const SYMBOL_FILES = ${JSON.stringify(files, null, 2).replace(/"/g, "'")};\n`);
}

main();
