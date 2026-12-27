// Seiten, auf denen Hersteller Symbole und Visio-Schablonen anbieten. Nur Links: vibeboard lädt von dort nichts und liefert nichts davon mit.
import { T } from './i18n.js';
import { h } from './util.js';

const VISIO = 'Visio', SVG = 'SVG';
const SOURCES = [
  { name: 'AWS', url: 'https://aws.amazon.com/architecture/icons/', kinds: [SVG], note: T('Architektur-Symbole als ZIP-Archiv, der Aufbau wird erkannt.') },
  { name: 'Microsoft Azure', url: 'https://learn.microsoft.com/azure/architecture/icons/', kinds: [SVG], note: T('Architektur-Symbole als ZIP-Archiv, der Aufbau wird erkannt. Erlaubt sind Diagramme, Schulungen und Dokumentation.') },
  { name: 'Google Cloud', url: 'https://cloud.google.com/icons', kinds: [SVG], note: T('Produktsymbole als ZIP-Archiv, der Aufbau wird erkannt.') },
  { name: 'Cisco', url: 'https://www.cisco.com/c/en/us/products/visio-stencil-listing.html', kinds: [VISIO], note: T('Geräte von Cisco, überwiegend im älteren Format .vss.') },
  { name: 'Fortinet', url: 'https://www.fortinet.com/resources/icon-library', kinds: [], note: T('Symbolbibliothek des Herstellers.') },
  { name: 'Oracle Cloud', url: 'https://docs.oracle.com/iaas/Content/General/Reference/graphicsfordiagrams.htm', kinds: [], note: T('Symbole für Architekturdiagramme.') },
  { name: 'NetApp', url: 'http://www.visiocafe.com/netapp.htm', kinds: [VISIO], note: T('Über VisioCafe. Viele Schablonen enthalten nur Bilder. Die beiliegende Lizenz untersagt das Ändern, Weitergeben und Bereitstellen in Netzwerkdiensten.') },
  { name: 'VisioCafe', url: 'https://www.visiocafe.com/', kinds: [VISIO], note: T('Sammlung mit Schablonen vieler Hersteller, etwa Dell, HPE, IBM, Lenovo und Nutanix. Die Bedingungen liegen jedem Archiv bei.') },
];

export function vendorLinks() {
  return h('details', { class: 'vendor-links' },
    h('summary', {}, T('Wo gibt es Symbole der Hersteller?')),
    h('p', { class: 'muted small' }, T('vibeboard lädt von diesen Seiten nichts selbst. Lies vor dem Import die Bedingungen: Manche Hersteller erlauben nur bestimmte Zwecke oder verbieten das Verändern und das Bereitstellen für andere.')),
    h('table', { class: 'admin-table' }, h('tbody', {}, SOURCES.map((s) => h('tr', {},
      h('td', {}, h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.name)),
      h('td', { class: 'muted' }, s.kinds.join(', ')),
      h('td', { class: 'muted' }, s.note))))),
    h('p', { class: 'muted small' }, T('Ältere Schablonen (.vss) lassen sich nicht direkt lesen. Öffne sie in Visio und speichere sie als .vssx.')));
}
