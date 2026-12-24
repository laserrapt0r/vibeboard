'use strict';
// Selbst gebaute Proben im Aufbau echter Visio-Dateien: Schablonen, geerbte Zellen, Gruppen, Einheiten und Maßstab, mehrere Seiten.
const NS = 'xmlns="http://schemas.microsoft.com/office/visio/2012/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xml:space="preserve"';
const VISIO = 'http://schemas.microsoft.com/visio/2010/relationships/', OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const typeUri = (t) => (['theme', 'image'].includes(t) ? OFFICE : VISIO) + t;
const HEAD = "<?xml version='1.0' encoding='utf-8' ?>\n";

const cells = (o) => Object.entries(o).map(([n, v]) => (Array.isArray(v) ? `<Cell N='${n}' V='${v[0]}' U='${v[1]}'${v[2] ? ` F='${v[2]}'` : ''}/>` : `<Cell N='${n}' V='${v}'/>`)).join('');
const rels = (list) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target, mode]) => `<Relationship Id="${id}" Type="${typeUri(type)}" Target="${target}"${mode ? ` TargetMode="${mode}"` : ''}/>`).join('')}</Relationships>`;
const geo = (rows, flags = {}, ix = 0) => `<Section N='Geometry' IX='${ix}'>${cells({ NoFill: 0, NoLine: 0, NoShow: 0, ...flags })}${rows.map(([t, o], i) => `<Row T='${t}' IX='${i + 1}'>${cells(o)}</Row>`).join('')}</Section>`;
const poly = (pts, flags, ix) => geo(pts.map(([X, Y], i) => [i ? 'RelLineTo' : 'RelMoveTo', { X, Y }]), flags, ix);
const RECT = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
const shape = (id, attrs, inner) => `<Shape ID='${id}' Type='Shape'${Object.entries(attrs).map(([k, v]) => ` ${k}='${v}'`).join('')}>${inner}</Shape>`;

// 7 und 8 bauen aufeinander auf: ein Kreis
const STYLES = `<StyleSheets><StyleSheet ID='0' NameU='No Style'>${cells({ LineWeight: ['0.01', 'PT'], LineColor: 0, LinePattern: 1, FillForegnd: 1, FillPattern: 1, VerticalAlign: 1, BeginArrow: 0, EndArrow: 0 })}<Section N='Character'><Row IX='0'>${cells({ Font: 'Calibri', Color: 0, Style: 0, Size: ['0.1666666666666667', 'PT'] })}</Row></Section><Section N='Paragraph'><Row IX='0'>${cells({ HorzAlign: 1, Bullet: 0 })}</Row></Section></StyleSheet>
<StyleSheet ID='3' NameU='Normal' LineStyle='0' FillStyle='0' TextStyle='0'>${cells({ LineColor: '#336699' })}</StyleSheet><StyleSheet ID='6' NameU='Theme' LineStyle='3' FillStyle='3' TextStyle='3'>${cells({ FillForegnd: ['Themed', 'STR', 'THEMEVAL()'] })}</StyleSheet><StyleSheet ID='7' NameU='A' LineStyle='8' FillStyle='8' TextStyle='8'/><StyleSheet ID='8' NameU='B' LineStyle='7' FillStyle='7' TextStyle='7'/></StyleSheets>`;
const THEME = `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:accent1><a:srgbClr val="5B9BD5"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2></a:clrScheme></a:themeElements></a:theme>`;

/** pages: [{ name, cells, shapes, connects, sheet, background, rels }], masters: { ID: { name, shapes, rels } }, extra: weitere Dateien */
function sample({ pages, masters = {}, extra = [] }) {
  const ids = Object.keys(masters);
  const part = (path, data, own) => [{ name: path, data }, ...(own ? [{ name: path.replace(/([^/]+)$/, '_rels/$1.rels'), data: rels(own) }] : [])];
  return [
    { name: '[Content_Types].xml', data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>` },
    { name: '_rels/.rels', data: rels([['rId1', 'document', 'visio/document.xml']]) },
    ...part('visio/document.xml', `${HEAD}<VisioDocument ${NS}><Colors><ColorEntry IX='24' RGB='#123456'/></Colors><FaceNames><FaceName ID='33' NameU='Times New Roman'/></FaceNames>${STYLES}</VisioDocument>`, [['rId1', 'masters', 'masters/masters.xml'], ['rId2', 'pages', 'pages/pages.xml'], ['rId3', 'theme', 'theme/theme1.xml']]),
    { name: 'visio/theme/theme1.xml', data: THEME },
    ...part('visio/masters/masters.xml', `${HEAD}<Masters ${NS}>${ids.map((id) => `<Master ID='${id}' NameU='${masters[id].name}'><Rel r:id='rId${id}'/></Master>`).join('')}</Masters>`, ids.map((id) => ['rId' + id, 'master', `master${id}.xml`])),
    ...ids.flatMap((id) => part(`visio/masters/master${id}.xml`, `${HEAD}<MasterContents ${NS}><Shapes>${masters[id].shapes}</Shapes></MasterContents>`, masters[id].rels)),
    ...part('visio/pages/pages.xml', `${HEAD}<Pages ${NS}>${pages.map((p, i) => `<Page ID='${i}' NameU='Page-${i + 1}' Name='${p.name || ''}'${p.background ? " Background='1'" : ''}><PageSheet LineStyle='0' FillStyle='0' TextStyle='0'>${cells({ PageWidth: 10, PageHeight: 8, PageScale: ['1', 'IN_F'], DrawingScale: ['1', 'IN_F'], ...p.cells })}${p.sheet || ''}</PageSheet><Rel r:id='rId${i + 1}'/></Page>`).join('')}</Pages>`, pages.map((_, i) => [`rId${i + 1}`, 'page', `page${i + 1}.xml`])),
    ...pages.flatMap((p, i) => part(`visio/pages/page${i + 1}.xml`, `${HEAD}<PageContents ${NS}><Shapes>${p.shapes}</Shapes>${p.connects ? `<Connects>${p.connects}</Connects>` : ''}</PageContents>`, p.rels)),
    ...extra,
  ];
}

module.exports = { sample, shape, cells, geo, poly, RECT };
