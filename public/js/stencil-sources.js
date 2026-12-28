// Seiten, auf denen Hersteller Symbole und Visio-Schablonen anbieten. Nur Links: vibeboard lädt von dort nichts und liefert nichts davon mit.
import { T } from './i18n.js';
import { h } from './util.js';

const VISIO = 'Visio', SVG = 'SVG';
const SOURCES = [
  { name: 'AWS', url: 'https://aws.amazon.com/architecture/icons/', kinds: [SVG], note: T('Architektur-Symbole als ZIP-Archiv, der Aufbau wird erkannt.') },
  { name: 'Check Point', url: 'https://support.checkpoint.com/results/sk/sk101866', kinds: [VISIO], note: T('Über NetZoom, es gelten dessen Lizenzbedingungen.') },
  { name: 'Cisco', url: 'https://www.cisco.com/c/en/us/products/visio-stencil-listing.html', kinds: [VISIO], note: T('Geräte von Cisco, überwiegend im älteren Format .vss.') },
  { name: 'Extreme Networks', url: 'https://www.extremenetworks.com/support/visio-stencils', kinds: [VISIO], note: T('Schablonen im älteren Format .vss.') },
  { name: 'F5', url: 'https://www.f5.com/resources/visio-stencils', kinds: [VISIO], note: T('Die Schablonen enthalten eingebettete Bilder, die sich noch nicht übernehmen lassen.') },
  { name: 'Fortinet', url: 'https://www.fortinet.com/resources/icon-library', kinds: [], note: T('Symbolbibliothek des Herstellers.') },
  { name: 'Google Cloud', url: 'https://cloud.google.com/icons', kinds: [SVG], note: T('Produktsymbole als ZIP-Archiv, der Aufbau wird erkannt.') },
  { name: 'Hitachi Vantara', url: 'https://www.visiocafe.com/hitachi.htm', kinds: [VISIO], note: T('Über VisioCafe. Die Schablonen bestehen überwiegend aus eingebetteten Bildern, die sich noch nicht übernehmen lassen.') },
  { name: 'Microsoft Azure', url: 'https://learn.microsoft.com/azure/architecture/icons/', kinds: [SVG], note: T('Architektur-Symbole als ZIP-Archiv, der Aufbau wird erkannt. Erlaubt sind Diagramme, Schulungen und Dokumentation.') },
  { name: 'Microsoft Dynamics 365', url: 'https://learn.microsoft.com/dynamics365/get-started/icons', kinds: [SVG], note: T('Symbole als ZIP-Archiv. Erlaubt sind Diagramme, Schulungen und Dokumentation.') },
  { name: 'Microsoft Entra', url: 'https://learn.microsoft.com/entra/architecture/architecture-icons', kinds: [SVG], note: T('Symbole als ZIP-Archiv. Erlaubt sind Diagramme, Schulungen und Dokumentation.') },
  { name: 'Microsoft Fabric', url: 'https://learn.microsoft.com/fabric/fundamentals/icons', kinds: [SVG], note: T('Symbole als ZIP-Archiv. Erlaubt sind Diagramme, Schulungen und Dokumentation.') },
  { name: 'Microsoft Power Platform', url: 'https://learn.microsoft.com/power-platform/guidance/icons', kinds: [SVG], note: T('Symbole als ZIP-Archiv. Erlaubt sind Diagramme, Schulungen und Dokumentation.') },
  { name: 'NetApp', url: 'http://www.visiocafe.com/netapp.htm', kinds: [VISIO], note: T('Über VisioCafe. Viele Schablonen enthalten nur Bilder. Die beiliegende Lizenz untersagt das Ändern, Weitergeben und Bereitstellen in Netzwerkdiensten.') },
  { name: 'Oracle Cloud', url: 'https://docs.oracle.com/iaas/Content/General/Reference/graphicsfordiagrams.htm', kinds: [], note: T('Symbole für Architekturdiagramme.') },
  { name: 'Palo Alto Networks', url: 'https://www.paloaltonetworks.com/company/press-kit', kinds: [VISIO], note: T('Die Schablonen enthalten eingebettete Bilder, die sich noch nicht übernehmen lassen.') },
  { name: 'Panduit', url: 'https://www.panduit.com/en/support/tools/visio.html', kinds: [VISIO], note: T('Schablonen im älteren Format .vss.') },
  { name: 'SAP BTP', url: 'https://github.com/SAP/btp-solution-diagrams', kinds: [SVG], note: T('Symbolbibliothek auf GitHub unter der Apache-Lizenz 2.0.') },
  { name: 'TP-Link', url: 'https://www.tp-link.com/en/support/faq/1520/', kinds: [VISIO], note: T('Schablonen im älteren Format .vss.') },
  { name: 'Veeam', url: 'https://www.veeam.com/company/brand-resource-center', kinds: [SVG], note: T('Architektur-Symbole als ZIP-Archiv.') },
  { name: 'VMware', url: 'https://github.com/h0bbel/vmware-stencils', kinds: [VISIO, SVG], note: T('Inoffizielle Kopie auf GitHub, Stand 2020, ohne Angabe einer Lizenz. Eine offizielle Seite ist nicht bekannt.') },
  { name: 'WatchGuard', url: 'https://www.watchguard.com/wgrd-resource-center/visio-icons', kinds: [VISIO], note: T('Schablonen im älteren Format .vss.') },
  { name: 'VisioCafe', url: 'https://www.visiocafe.com/', kinds: [VISIO], note: T('Sammlung mit Schablonen vieler Hersteller, etwa Cohesity, Dell, Eaton, HPE, Huawei, IBM, Lenovo, Nutanix, Pure Storage und QNAP. Die Bedingungen liegen jedem Archiv bei.') },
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
