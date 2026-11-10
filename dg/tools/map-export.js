#!/usr/bin/env node
/* Renders the response map (extension/src/core/policy.js) as:
 *   <out>/DriftGuard map/        an Obsidian vault: one note per node with [[links]], folders by type, graph colours,
 *                                and "DriftGuard map.canvas" laying out situation -> context -> nudge -> response -> rule
 *   <out>/graph.json             nodes and links, for anything else that wants the map
 *   <out>/index.html             the interactive page (graph view, flow view, search, filters, notes)
 *   node tools/map-export.js [out]        (default: map)
 * The extension runs on the same data, so the map cannot drift from what the code does. */
'use strict';
const fs = require('fs'), path = require('path');
const PO = require(path.join(__dirname, '..', 'extension', 'src', 'core', 'policy.js'));
const OUT = path.resolve(process.argv[2] || path.join(__dirname, '..', 'map'));
const errs = PO.checkMap();
if (errs.length) { console.error('map has broken links:', errs); process.exit(1); }

const TYPES = [
  { type: 'situation', folder: '1 Situations', label: 'Situations', tag: 'situation', color: 0x2f6fde },
  { type: 'context', folder: '2 Contexts', label: 'Contexts', tag: 'context', color: 0x7a4fd6 },
  { type: 'intervention', folder: '3 Nudges and blocks', label: 'Nudges and blocks', tag: 'intervention', color: 0xd9480f },
  { type: 'response', folder: '4 Responses', label: 'Responses', tag: 'response', color: 0x0f8f6c },
  { type: 'rule', folder: '5 Rules', label: 'Rules', tag: 'rule', color: 0xb7791f },
  { type: 'evidence', folder: '6 Evidence from the tester logs', label: 'Evidence', tag: 'evidence', color: 0xd6336c },
  { type: 'reference', folder: '7 Research', label: 'Research', tag: 'reference', color: 0x64748b }
];
const T = Object.fromEntries(TYPES.map((t) => [t.type, t]));
const GROUP = { message: 'Message', after: 'If you stay', exit: 'Way out', friction: 'Friction', block: 'Block', commitment: 'Commitment' };

const fileName = (title) => title.replace(/["“”]/g, '').replace(/[\\/:*?<>|#^[\]]/g, '').replace(/\s+/g, ' ').trim();
const nodes = PO.NODES.map((n) => Object.assign({}, n, { file: fileName(n.title) }));
const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
const seen = new Set();
for (const n of nodes) { if (seen.has(n.file)) throw new Error('two notes would share the file name ' + n.file); seen.add(n.file); }
const backlinks = {};
for (const n of nodes) for (const l of n.links) (backlinks[l] || (backlinks[l] = [])).push(n.id);
const wiki = (id) => { const n = byId[id]; return n.file === n.title ? '[[' + n.file + ']]' : '[[' + n.file + '|' + n.title + ']]'; };

// ------------------------------------------------------------------ the vault
const VAULT = path.join(OUT, 'DriftGuard map');
fs.rmSync(VAULT, { recursive: true, force: true });
for (const t of TYPES) fs.mkdirSync(path.join(VAULT, t.folder), { recursive: true });
fs.mkdirSync(path.join(VAULT, '.obsidian'), { recursive: true });
const yamlStr = (s) => JSON.stringify(String(s));
for (const n of nodes) {
  const t = T[n.type];
  const fm = ['---', 'id: ' + n.id, 'type: ' + n.type, 'tags: [' + t.tag + (n.group ? ', ' + n.group : '') + ']'];
  if (n.file !== n.title) fm.push('aliases: [' + yamlStr(n.title) + ']');
  if (n.gene) fm.push('gene: ' + yamlStr(n.gene));
  if (n.key) fm.push('context: ' + yamlStr(n.key));
  if (n.url) fm.push('source: ' + n.url);
  fm.push('---', '');
  const body = ['# ' + n.title, '', '**' + n.short + '**', '', n.body, ''];
  if (n.url) body.push('[Read it](' + n.url + ')', '');
  if (n.type === 'context') {
    const b = PO.beliefs(n.ctx), rows = [];
    for (const k of Object.keys(b)) { const [a, bb] = b[k]; rows.push('| ' + k.replace(':', ' = ') + ' | ' + Math.round((100 * a) / (a + bb)) + '% |'); }
    body.push('## Starting beliefs', '', 'Chance that a nudge carrying this gene ends in leaving or settling, before any results exist (worth ' + PO.BELIEF_ESS + ' nudges).', '', '| gene | belief |', '|---|---|', ...rows, '');
  }
  if (n.links.length) body.push('## Links', '', ...n.links.map((l) => '- ' + wiki(l)), '');
  fs.writeFileSync(path.join(VAULT, t.folder, n.file + '.md'), fm.concat(body).join('\n'));
}
// a home note that lists everything, by type
const home = ['---', 'tags: [home]', '---', '', '# DriftGuard map', '',
  'How DriftGuard reads a situation, which of its nudges and blocks it tries, how it tells your responses apart, and what it does next. The extension runs on the same data (`extension/src/core/policy.js`), so this map is what the code does.', '',
  'Open the graph view (colours by type) or the canvas **DriftGuard map** for the left-to-right flow: situation, context, nudge or block, response, rule.', ''];
for (const t of TYPES) home.push('## ' + t.label, '', ...nodes.filter((n) => n.type === t.type).map((n) => '- ' + wiki(n.id) + ': ' + n.short), '');
fs.writeFileSync(path.join(VAULT, 'DriftGuard map.md'), home.join('\n'));
// graph colours by type
const graph = { 'collapse-filter': false, search: '', showTags: false, showAttachments: false, hideUnresolved: true, showOrphans: true,
  colorGroups: TYPES.map((t) => ({ query: 'tag:#' + t.tag, color: { a: 1, rgb: t.color } })),
  'collapse-color-groups': false, showArrow: true, textFadeMultiplier: -0.6, nodeSizeMultiplier: 1.1, lineSizeMultiplier: 0.8,
  centerStrength: 0.45, repelStrength: 12, linkStrength: 1, linkDistance: 220, scale: 0.6 };
fs.writeFileSync(path.join(VAULT, '.obsidian', 'graph.json'), JSON.stringify(graph, null, 2));
fs.writeFileSync(path.join(VAULT, '.obsidian', 'app.json'), JSON.stringify({ alwaysUpdateLinks: true }, null, 2));
// the canvas: five columns for the flow, evidence and research below
const FLOW = ['situation', 'context', 'intervention', 'response', 'rule'];
const W = 340, H = 120, GX = 120, GY = 36, canvas = { nodes: [], edges: [] };
const CANVAS_COLOR = { situation: '5', context: '6', intervention: '2', response: '4', rule: '3', evidence: '1', reference: '0' };
FLOW.forEach((type, col) => {
  const list = nodes.filter((n) => n.type === type);
  canvas.nodes.push({ id: 'h-' + type, type: 'text', text: '## ' + T[type].label, x: col * (W + GX), y: -110, width: W, height: 70 });
  list.forEach((n, row) => canvas.nodes.push({ id: n.id, type: 'file', file: T[type].folder + '/' + n.file + '.md', x: col * (W + GX), y: row * (H + GY), width: W, height: H, color: CANVAS_COLOR[type] }));
});
const flowRows = Math.max(...FLOW.map((t) => nodes.filter((n) => n.type === t).length));
['evidence', 'reference'].forEach((type, k) => {
  const list = nodes.filter((n) => n.type === type), y0 = (flowRows + 1) * (H + GY) + k * 3 * (H + GY);
  canvas.nodes.push({ id: 'h-' + type, type: 'text', text: '## ' + T[type].label, x: 0, y: y0 - 110, width: W, height: 70 });
  list.forEach((n, i) => canvas.nodes.push({ id: n.id, type: 'file', file: T[type].folder + '/' + n.file + '.md', x: (i % 7) * (W + GX), y: y0 + Math.floor(i / 7) * (H + GY), width: W, height: H, color: CANVAS_COLOR[type] }));
});
let eid = 0;
for (const n of nodes) {
  for (const l of n.links) {
    const a = FLOW.indexOf(n.type), b = FLOW.indexOf(byId[l].type);
    if (a < 0 || b < 0 || b !== a + 1) continue; // only the left-to-right flow, so the canvas stays readable
    canvas.edges.push({ id: 'e' + (eid++), fromNode: n.id, fromSide: 'right', toNode: l, toSide: 'left' });
  }
}
fs.writeFileSync(path.join(VAULT, 'DriftGuard map.canvas'), JSON.stringify(canvas, null, 1));

// ------------------------------------------------------------------ graph.json and the page
const data = {
  types: TYPES.map((t) => ({ type: t.type, label: t.label, color: '#' + t.color.toString(16).padStart(6, '0') })),
  groups: GROUP,
  nodes: nodes.map((n) => ({ id: n.id, type: n.type, title: n.title, short: n.short, body: n.body, group: n.group || '', url: n.url || '', ctx: n.ctx, key: n.key || '',
    beliefs: n.type === 'context' ? Object.entries(PO.beliefs(n.ctx)).map(([k, [a, b]]) => [k, Math.round((100 * a) / (a + b))]) : undefined })),
  links: nodes.flatMap((n) => n.links.map((l) => [n.id, l]))
};
fs.writeFileSync(path.join(OUT, 'graph.json'), JSON.stringify(data, null, 1));
const tpl = fs.readFileSync(path.join(__dirname, 'map-page.html'), 'utf8');
const page = tpl.replace('/*GRAPH_DATA*/null', JSON.stringify(data));
fs.writeFileSync(path.join(OUT, 'map-fragment.html'), page); // for publishing as an artifact (the host adds the document wrapper)
// a full document: the template's title, metas, links and style go in <head>, the rest in <body>
function wrapDoc(html, viewport) {
  const cut = html.indexOf('</style>') + '</style>'.length;
  return '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="' + viewport + '">\n' +
    html.slice(0, cut).trim() + '\n</head>\n<body>\n' + html.slice(cut).trim() + '\n</body>\n</html>\n';
}
fs.writeFileSync(path.join(OUT, 'index.html'), wrapDoc(page, 'width=device-width, initial-scale=1, viewport-fit=cover'));
// the same page inside the extension (Settings links to it): extension pages allow no inline script and DriftGuard
// loads nothing from the network on its own pages, so the script and data are separate files and the fonts are local
const EXT = path.join(__dirname, '..', 'extension');
const m = tpl.match(/<script>([\s\S]*)<\/script>/);
const extHtml = tpl.replace(m[0], '<script src="map-data.js"></script>\n<script src="map.js"></script>')
  .replace(/<link rel="(preconnect|stylesheet)"[^>]*>\n/g, '')
  .replace('<p class="foot">', '<p class="foot">This copy is part of the extension and works offline. ');
fs.writeFileSync(path.join(EXT, 'map.html'), wrapDoc(extHtml, 'width=device-width, initial-scale=1'));
fs.writeFileSync(path.join(EXT, 'map.js'), '// generated by tools/map-export.js from tools/map-page.html\n' + m[1].replace('/*GRAPH_DATA*/null', 'self.DG_MAP'));
fs.writeFileSync(path.join(EXT, 'map-data.js'), '// generated by tools/map-export.js from extension/src/core/policy.js\nself.DG_MAP = ' + JSON.stringify(data) + ';\n');
console.log('map: ' + nodes.length + ' notes, ' + data.links.length + ' links -> ' + path.relative(process.cwd(), OUT) + '/ (vault, canvas with ' + canvas.edges.length + ' flow edges, graph.json, index.html)');
