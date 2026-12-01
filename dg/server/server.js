#!/usr/bin/env node
/* 10x Blocker learning server. Zero dependencies: `node server/server.js`.
 *
 *   GET  /, /privacy         public page: what the server is, live numbers, the privacy policy (server/pages.js)
 *   GET  /admin              the feedback inbox; it asks for ADMIN_TOKEN and reads /v1/admin/feedback with it
 *   GET  /bye, POST /bye     the goodbye page the browser opens when the extension is removed; one tap says why
 *   GET  /v1/admin/goodbyes  why people removed it: counts per reason and what they wrote (needs ADMIN_TOKEN)
 *   GET  /v1/admin/usage     the last 30 days of plain counts: nudges and false alarms by kind of page (needs ADMIN_TOKEN)
 *   GET  /v1/bundle          model + site priors + nudge catalog for devices
 *   POST /v1/report          one daily report from a device (validated strictly, 4 KB max)
 *   GET  /v1/stats           public numbers about the network, and the recent change log
 *   POST /v1/feedback        a suggestion or complaint typed in the extension's popup (1000 characters max)
 *   POST /v1/admin/close     close the current round now (needs ADMIN_TOKEN, at least 24 characters)
 *   GET  /v1/admin/feedback  read the feedback, newest first (needs ADMIN_TOKEN); ?format=text for plain text
 *   GET  /health             200 while it answers and saves its state; 503 once saving has failed for 5 minutes
 *
 * Built to run unattended (see DEPLOY.md):
 *  - no request can crash it: each one is handled inside a try/catch, and bad URLs or bodies get a 4xx;
 *  - slow, oversized or malformed requests are cut off, and the in-memory rate-limit table has a size cap;
 *  - the state is written atomically (temp file, fsync, rename) and a dated copy is kept each day in backups/;
 *  - an unreadable state file at start is set aside and the newest good backup is used instead;
 *  - SIGTERM/SIGINT (docker stop) stop new connections, save and exit; an unexpected error exits non-zero without
 *    saving a possibly half-updated state, so the restart policy brings it back from the last good save.
 *
 * Privacy on the server side: IP addresses are never written anywhere. For rate limiting, an address (for IPv6, its
 * /64 network) is hashed with a random salt that exists only in memory and is replaced every day, so even the
 * in-memory table cannot be linked across days. Reports carry no device id, so there is nothing to join them on.
 *
 * Environment (defaults in brackets): PORT [8787], HOST [0.0.0.0], DATA_DIR [server/data], ADMIN_TOKEN,
 *   TRUST_PROXY [0]: how many reverse proxies sit in front (1 behind Caddy or nginx); the client address is then
 *     taken that many entries from the right of X-Forwarded-For, the part no client can forge,
 *   REPORTS_PER_DAY [10] per address, PER_ROUND_PER_ADDRESS [2], MAX_ADDRESSES [200000], BACKUP_DAYS [14],
 *   FEEDBACK_PER_DAY [5] per address, FEEDBACK_KEEP [5000] newest messages kept,
 *   MIN_REPORTS [10], MAX_ROUND_HOURS [168], MIN_GRADIENTS [20], MAX_CONNECTIONS [2000],
 *   HEADERS_TIMEOUT_MS [10000], REQUEST_TIMEOUT_MS [15000],
 *   CONTACT_EMAIL: shown as a contact on the public page's privacy policy (empty: only the extension's feedback box),
 *   STORE_URL: the extension's store page, for "Add it again" on the goodbye page (https only; empty hides the link). */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./core.js');
const NET = require('./net.js');
const PG = require('./pages.js');
const M = require(path.join(__dirname, '..', 'extension', 'src', 'core', 'model.js'));

const env = process.env;
const num = (k, d) => { const v = env[k]; const n = Number(v); return v !== undefined && v !== '' && Number.isFinite(n) ? n : d; };
const PORT = num('PORT', 8787);
const HOST = env.HOST || '0.0.0.0';
const DATA_DIR = path.resolve(env.DATA_DIR || path.join(__dirname, 'data'));
const ADMIN = env.ADMIN_TOKEN && env.ADMIN_TOKEN.length >= 24 ? env.ADMIN_TOKEN : '';
const tp = String(env.TRUST_PROXY || '').trim().toLowerCase();
const PROXY_HOPS = tp === 'true' ? 1 : Math.max(0, Math.floor(Number(tp) || 0));
const PER_DAY = num('REPORTS_PER_DAY', 10);
const PER_ROUND = num('PER_ROUND_PER_ADDRESS', 2);
const MAX_ADDRESSES = num('MAX_ADDRESSES', 200000);
const BACKUP_DAYS = Math.max(1, num('BACKUP_DAYS', 14));
const FEEDBACK_PER_DAY = num('FEEDBACK_PER_DAY', 5);
const FEEDBACK_KEEP = Math.max(1, num('FEEDBACK_KEEP', 5000));
const FEEDBACK_MAX = 1000;
const MAX_BODY = 4096;
const CONTACT = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[a-z]{2,}$/i.test(String(env.CONTACT_EMAIL || '').trim()) ? String(env.CONTACT_EMAIL).trim() : '';
const STORE_URL = (() => { try { const u = new URL(String(env.STORE_URL || '').trim()); return u.protocol === 'https:' ? u.href : ''; } catch (e) { return ''; } })();
const BYE_PER_DAY = 3, BYE_KEEP = 5000, BYE_TEXT_MAX = 600;
const config = {};
if (env.MIN_REPORTS) config.minReports = Number(env.MIN_REPORTS);
if (env.MAX_ROUND_HOURS) config.maxRoundHours = Number(env.MAX_ROUND_HOURS);
if (env.MIN_GRADIENTS) config.minGradients = Number(env.MIN_GRADIENTS);

const stamp = () => new Date().toISOString();
const log = (msg) => console.log(stamp() + ' ' + msg);
const warn = (msg) => console.error(stamp() + ' ' + msg);
if (env.ADMIN_TOKEN && !ADMIN) warn('ADMIN_TOKEN is shorter than 24 characters, so the admin endpoint stays off');

// ------------------------------------------------------------------ state: load, recover, save, back up
const FILE = path.join(DATA_DIR, 'state.json');
const BACKUPS = path.join(DATA_DIR, 'backups');
fs.mkdirSync(BACKUPS, { recursive: true });

function readState(file) {
  const s = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!s || typeof s !== 'object' || !s.model || !s.round || !s.catalog || !Array.isArray(s.sites)) throw new Error('not a 10x Blocker state');
  return s;
}
const backupsNewestFirst = () => {
  try { return fs.readdirSync(BACKUPS).filter((f) => /^state-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse().map((f) => path.join(BACKUPS, f)); } catch (e) { return []; }
};
function fromBackups() {
  for (const b of backupsNewestFirst()) {
    try {
      const s = readState(b);
      if (s.model.schema === M.SCHEMA) { warn('restored the state from ' + path.relative(DATA_DIR, b)); return s; }
    } catch (e) { warn(path.relative(DATA_DIR, b) + ' is unreadable too (' + e.message + ')'); }
  }
  return null;
}
function loadState() {
  let s = null;
  if (fs.existsSync(FILE)) {
    try { s = readState(FILE); } catch (e) {
      const aside = path.join(DATA_DIR, 'state.corrupt-' + stamp().replace(/[:.]/g, '-') + '.json');
      try { fs.renameSync(FILE, aside); } catch (e2) { /* keep going */ }
      warn('state.json could not be read (' + e.message + '); it was kept as ' + path.basename(aside));
      s = fromBackups();
    }
    // a state from an older feature schema holds a model on another scale: keep it aside and start fresh
    if (s && s.model.schema !== M.SCHEMA) {
      const aside = path.join(DATA_DIR, 'state.' + (s.model.schema || 'old') + '.json');
      try { fs.renameSync(FILE, aside); } catch (e) { /* keep going */ }
      log('started a fresh state for feature schema ' + M.SCHEMA + ' (the old one was kept as ' + path.basename(aside) + ')');
      s = null;
    }
  } else if (backupsNewestFirst().length) {
    warn('state.json is missing but backups exist; to start over on purpose, delete the whole data folder');
    s = fromBackups();
  }
  s = s || C.newState(Date.now(), config);
  s.config = Object.assign({}, C.DEFAULTS, config); // tuning comes from the code and the environment, never from an old file
  return s;
}
let state = loadState();

function writeDurable(file, text) {
  const tmp = file + '.tmp';
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
  try { const d = fs.openSync(path.dirname(file), 'r'); try { fs.fsyncSync(d); } finally { fs.closeSync(d); } } catch (e) { /* not on every filesystem */ }
}
let saveTimer = null, dirty = false, lastSaveAt = 0, saveError = '', failingSince = 0, backupDay = '';
function backupDaily(text) {
  const day = stamp().slice(0, 10);
  if (day === backupDay) return;
  try {
    const f = path.join(BACKUPS, 'state-' + day + '.json');
    if (!fs.existsSync(f)) writeDurable(f, text);
    backupDay = day;
    for (const old of backupsNewestFirst().slice(BACKUP_DAYS)) fs.unlinkSync(old);
  } catch (e) { warn('could not write the daily backup: ' + e.message); }
}
function saveNow() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  try {
    const text = JSON.stringify(state);
    writeDurable(FILE, text);
    dirty = false; lastSaveAt = Date.now(); saveError = ''; failingSince = 0;
    backupDaily(text);
    return true;
  } catch (e) {
    saveError = e.code || e.message;
    if (!failingSince) failingSince = Date.now();
    warn('could not save the state: ' + e.message);
    return false;
  }
}
function save() { dirty = true; if (!saveTimer) saveTimer = setTimeout(saveNow, 2000); }

// ------------------------------------------------------------------ rate limits (memory only, daily salt)
const clientAddress = (req) => NET.clientAddress(req.socket.remoteAddress, req.headers['x-forwarded-for'], PROXY_HOPS);
let salt = crypto.randomBytes(16), saltDay = stamp().slice(0, 10), counts = new Map(), adminFails = new Map(), fbCounts = new Map(), byeCounts = new Map(), fullNoted = false;
let roundCounts = new Map(), roundOf = state.rounds;
function keyOf(req) {
  const day = stamp().slice(0, 10);
  if (day !== saltDay) { salt = crypto.randomBytes(16); saltDay = day; counts = new Map(); adminFails = new Map(); fbCounts = new Map(); byeCounts = new Map(); roundCounts = new Map(); fullNoted = false; }
  return crypto.createHmac('sha256', salt).update(clientAddress(req)).digest('base64').slice(0, 16);
}
function admitToday(k) {
  const n = counts.get(k);
  if (n === undefined && counts.size >= MAX_ADDRESSES) {
    if (!fullNoted) { warn('the rate-limit table is full (' + MAX_ADDRESSES + ' addresses today); new addresses are refused until tomorrow'); fullNoted = true; }
    return false;
  }
  counts.set(k, (n || 0) + 1);
  return (n || 0) + 1 <= PER_DAY;
}
function admitFeedback(k) {
  const n = fbCounts.get(k) || 0;
  if (!n && fbCounts.size >= MAX_ADDRESSES) return false;
  fbCounts.set(k, n + 1);
  return n + 1 <= FEEDBACK_PER_DAY;
}
function admitBye(k) {
  const n = byeCounts.get(k) || 0;
  if (!n && byeCounts.size >= MAX_ADDRESSES) return false;
  byeCounts.set(k, n + 1);
  return n + 1 <= BYE_PER_DAY;
}
// A goodbye: one of the fixed reasons, what was typed (optional, like feedback), the version, and the installed-for
// bucket from the address the extension set (0: under a day, 1: under a week, 7: under a month, 30: longer).
function cleanBye(form) {
  const reason = String(form.get('reason') || '');
  if (!PG.REASON_LABEL[reason]) return null;
  const text = String(form.get('text') || '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, BYE_TEXT_MAX);
  const v = String(form.get('v') || ''), d = String(form.get('d') || '');
  return { t: stamp().slice(0, 13) + ':00Z', ver: /^\d{1,3}(\.\d{1,4}){0,3}$/.test(v) ? v : '', d: ['0', '1', '7', '30'].indexOf(d) >= 0 ? Number(d) : null, reason, text };
}
// Feedback is kept as typed, minus control characters, with the time to the hour and the extension version. No
// address, no device id, nothing about the person's browsing.
function cleanFeedback(body) {
  if (!body || typeof body !== 'object' || typeof body.text !== 'string') return null;
  const text = body.text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!text || text.length > FEEDBACK_MAX) return null;
  const ver = typeof body.ver === 'string' && /^\d{1,3}(\.\d{1,4}){0,3}$/.test(body.ver) ? body.ver : '';
  return { t: stamp().slice(0, 13) + ':00Z', ver, text };
}
// No single network gets more than PER_ROUND reports into one round, so one address cannot fill a round alone.
function roundFull(k) {
  if (roundOf !== state.rounds) { roundCounts = new Map(); roundOf = state.rounds; }
  return (roundCounts.get(k) || 0) >= PER_ROUND;
}
function tokenOk(header) {
  if (!ADMIN) return false;
  const a = crypto.createHash('sha256').update(String(header || '')).digest(), b = crypto.createHash('sha256').update('Bearer ' + ADMIN).digest();
  return crypto.timingSafeEqual(a, b);
}

// ------------------------------------------------------------------ HTTP
const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store'
};
// Anyone may read the public bundle and stats. Reports are accepted from browsers only when they come from an
// extension: otherwise any website could make its visitors' browsers post reports from their addresses.
const EXT_ORIGIN = /^(chrome|moz|safari-web)-extension:\/\/[a-z0-9-]+$/i;
const READ_CORS = { 'Access-Control-Allow-Origin': '*' };
const reportCors = (origin) => (EXT_ORIGIN.test(origin) ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' } : { Vary: 'Origin' });
function sendText(res, code, text, extra) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(code, Object.assign({}, HEADERS, extra || {}));
  res.end(text);
}
const send = (res, code, obj, extra) => sendText(res, code, JSON.stringify(obj), extra);

function readBody(req, max) {
  const limit = max || MAX_BODY;
  return new Promise((resolve, reject) => {
    const tooLarge = () => Object.assign(new Error('too large'), { status: 413 });
    const len = Number(req.headers['content-length']);
    if (Number.isFinite(len) && len > limit) return reject(tooLarge());
    let size = 0, done = false; const chunks = [];
    req.on('data', (c) => { if (done) return; size += c.length; if (size > limit) { done = true; reject(tooLarge()); } else chunks.push(c); });
    req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(chunks).toString('utf8')); } });
    req.on('error', (e) => { if (!done) { done = true; reject(e); } });
    req.on('close', () => { if (!done) { done = true; reject(new Error('closed')); } });
  });
}

let bundleCache = null;
function bundleText(now) {
  if (!bundleCache || now - bundleCache.at > 60000 || bundleCache.rounds !== state.rounds || bundleCache.model !== state.model.version) {
    bundleCache = { text: JSON.stringify(C.bundle(state, now)), at: now, rounds: state.rounds, model: state.model.version };
  }
  return bundleCache.text;
}

function maybeClose(force) {
  const now = Date.now();
  if (!force && !C.roundDue(state, now)) return null;
  const r = C.closeRound(state, now);
  log('round ' + state.rounds + ' closed: ' + r.reports + ' reports, ' + r.gradients + ' gradients, ' +
    (r.model.stepped ? 'model -> v' + state.model.version : 'model kept (' + r.model.reason + ')') + (r.evolved ? ' | catalog v' + state.catalog.version : ''));
  saveNow();
  return r;
}

let stopping = false;
async function handle(req, res) {
  let url;
  try { url = new URL(req.url || '/', 'http://localhost'); } catch (e) { return send(res, 400, { ok: false, error: 'bad url' }, { Connection: 'close' }); }
  const p = url.pathname;
  const method = req.method === 'HEAD' ? 'GET' : req.method; // uptime monitors often use HEAD; Node sends no body for it
  const origin = String(req.headers.origin || '');
  if (method === 'OPTIONS') {
    if (p === '/v1/report' || p === '/v1/feedback') return EXT_ORIGIN.test(origin) ? sendText(res, 204, '', reportCors(origin)) : send(res, 403, { ok: false }, { Vary: 'Origin' });
    return sendText(res, 204, '', Object.assign({ 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '86400' }, READ_CORS));
  }
  if (method === 'GET' && (p === '/' || p === '/privacy')) {
    const now = Date.now();
    return sendText(res, 200, PG.home({ ok: !(failingSince && now - failingSince > 5 * 60000), now, reports: state.totals.reports, rounds: state.rounds,
      inRound: state.round.reports, minReports: state.config.minReports, maxRoundHours: state.config.maxRoundHours, opened: state.round.opened,
      model: state.model.version, variants: state.catalog.variants.length, lastRound: state.lastRound, contact: CONTACT }), PG.PAGE_HEADERS);
  }
  if (method === 'GET' && p === '/admin') return sendText(res, 200, PG.admin(), PG.ADMIN_HEADERS);
  if (method === 'GET' && p === '/admin.js') return sendText(res, 200, PG.ADMIN_JS, PG.JS_HEADERS);
  if (method === 'GET' && p === '/robots.txt') return sendText(res, 200, PG.ROBOTS, { 'Content-Type': 'text/plain; charset=utf-8' });
  if (method === 'GET' && p === '/bye') {
    const v = url.searchParams.get('v') || '', d = url.searchParams.get('d');
    return sendText(res, 200, PG.bye({ ver: /^\d{1,3}(\.\d{1,4}){0,3}$/.test(v) ? v : '', days: ['0', '1', '7', '30'].indexOf(d) >= 0 ? Number(d) : null,
      sent: url.searchParams.get('sent') === '1', store: STORE_URL }), PG.BYE_HEADERS);
  }
  if (method === 'POST' && p === '/bye') {
    // a plain form on this server's own page: browsers say where a form was sent from, so other sites cannot post it
    const site = String(req.headers['sec-fetch-site'] || '');
    if (site && site !== 'same-origin' && site !== 'none') return send(res, 403, { ok: false });
    if (stopping) return send(res, 503, { ok: false, error: 'restarting' }, { 'Retry-After': '60' });
    if (!/^application\/x-www-form-urlencoded\b/i.test(req.headers['content-type'] || '')) return send(res, 415, { ok: false, error: 'form only' });
    if (!admitBye(keyOf(req))) return sendText(res, 303, '', { Location: '/bye?sent=1' }); // already heard from this network today
    let form;
    // a form encodes each non-Latin letter as up to 9 bytes, so 600 characters can take 5.4 KB (Caddy allows 8 KB)
    try { form = new URLSearchParams(await readBody(req, 7800)); } catch (e) {
      return e.status === 413 ? send(res, 413, { ok: false, error: 'too large' }, { Connection: 'close' }) : send(res, 400, { ok: false });
    }
    const g = cleanBye(form);
    if (!g) return send(res, 400, { ok: false, error: 'pick one of the reasons' });
    const list = state.goodbyes || (state.goodbyes = []);
    list.push(g);
    if (list.length > BYE_KEEP) list.splice(0, list.length - BYE_KEEP);
    state.goodbyeCounts = state.goodbyeCounts || {};
    state.goodbyeCounts[g.reason] = (state.goodbyeCounts[g.reason] || 0) + 1;
    save();
    log('goodbye received (' + g.reason + (g.text ? ', ' + g.text.length + ' characters' : '') + ')');
    return sendText(res, 303, '', { Location: '/bye?sent=1' });
  }
  if (method === 'GET' && p === '/health') {
    const failing = !!failingSince && Date.now() - failingSince > 5 * 60000;
    return send(res, failing ? 503 : 200, { ok: !failing, model: state.model.version, rounds: state.rounds,
      saved: lastSaveAt ? new Date(lastSaveAt).toISOString() : null, saveError: saveError || undefined, uptimeSec: Math.round(process.uptime()) }, READ_CORS);
  }
  if (method === 'GET' && p === '/v1/bundle') return sendText(res, 200, bundleText(Date.now()), Object.assign({ 'Cache-Control': 'public, max-age=300' }, READ_CORS));
  if (method === 'GET' && p === '/v1/stats') {
    return send(res, 200, { rounds: state.rounds, reports: state.totals.reports, rejected: state.totals.rejected,
      model: state.model.version, catalog: state.catalog.version, variants: state.catalog.variants.length,
      currentRound: { reports: state.round.reports, since: state.round.opened }, lastRound: state.lastRound, log: state.log.slice(-20) }, READ_CORS);
  }
  if (method === 'POST' && p === '/v1/report') {
    const cors = reportCors(origin);
    if (origin && !EXT_ORIGIN.test(origin)) return send(res, 403, { ok: false, error: 'reports come from the extension' }, cors);
    if (stopping) return send(res, 503, { ok: false, error: 'restarting' }, Object.assign({ 'Retry-After': '60' }, cors));
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(res, 415, { ok: false, error: 'json only' }, cors);
    const k = keyOf(req);
    if (!admitToday(k)) return send(res, 429, { ok: false, error: 'too many reports from this network today' }, cors);
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) {
      return e.status === 413 ? send(res, 413, { ok: false, error: 'too large' }, Object.assign({ Connection: 'close' }, cors)) : send(res, 400, { ok: false, error: 'bad json' }, cors);
    }
    if (roundFull(k)) return send(res, 429, { ok: false, error: 'enough reports from this network this round' }, cors);
    const r = C.addReport(state, body, Date.now());
    if (!r.ok) return send(res, 400, r, cors);
    roundCounts.set(k, (roundCounts.get(k) || 0) + 1);
    save();
    try { maybeClose(false); } catch (e) { warn('closing the round failed: ' + e.message); }
    return send(res, 200, { ok: true, model: state.model.version }, cors);
  }
  if (method === 'POST' && p === '/v1/feedback') {
    const cors = reportCors(origin);
    if (origin && !EXT_ORIGIN.test(origin)) return send(res, 403, { ok: false, error: 'feedback comes from the extension' }, cors);
    if (stopping) return send(res, 503, { ok: false, error: 'restarting' }, Object.assign({ 'Retry-After': '60' }, cors));
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(res, 415, { ok: false, error: 'json only' }, cors);
    if (!admitFeedback(keyOf(req))) return send(res, 429, { ok: false, error: 'too many messages from this network today' }, cors);
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) {
      return e.status === 413 ? send(res, 413, { ok: false, error: 'too large' }, Object.assign({ Connection: 'close' }, cors)) : send(res, 400, { ok: false, error: 'bad json' }, cors);
    }
    const fb = cleanFeedback(body);
    if (!fb) return send(res, 400, { ok: false, error: 'text must be 1 to ' + FEEDBACK_MAX + ' characters' }, cors);
    const list = state.feedback || (state.feedback = []);
    list.push(fb);
    if (list.length > FEEDBACK_KEEP) list.splice(0, list.length - FEEDBACK_KEEP);
    save();
    log('feedback received (' + fb.text.length + ' characters)'); // the text itself stays out of the logs
    return send(res, 200, { ok: true }, cors);
  }
  if (p.startsWith('/v1/admin/')) {
    const k = keyOf(req);
    if ((adminFails.get(k) || 0) >= 20) return send(res, 429, { ok: false });
    if (!tokenOk(req.headers.authorization)) { adminFails.set(k, (adminFails.get(k) || 0) + 1); return send(res, 403, { ok: false }); }
    if (method === 'POST' && p === '/v1/admin/close') return send(res, 200, { ok: true, round: maybeClose(true), model: state.model.version });
    if (method === 'GET' && p === '/v1/admin/feedback') {
      const items = (state.feedback || []).slice().reverse();
      if (url.searchParams.get('format') === 'text') {
        return sendText(res, 200, items.length ? items.map((f) => f.t + (f.ver ? '  v' + f.ver : '') + '\n' + f.text).join('\n\n----\n\n') + '\n' : 'No feedback yet.\n',
          { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      return send(res, 200, { ok: true, count: items.length, items });
    }
    if (method === 'GET' && p === '/v1/admin/usage') return send(res, 200, Object.assign({ ok: true }, C.usageSummary(state, 30)));
    if (method === 'GET' && p === '/v1/admin/goodbyes') {
      const items = (state.goodbyes || []).slice().reverse();
      return send(res, 200, { ok: true, count: items.length, counts: state.goodbyeCounts || {}, labels: PG.REASON_LABEL, items });
    }
  }
  return send(res, 404, { ok: false, error: 'not found' });
}

const server = http.createServer({
  headersTimeout: num('HEADERS_TIMEOUT_MS', 10000),
  requestTimeout: num('REQUEST_TIMEOUT_MS', 15000),
  keepAliveTimeout: 5000,
  connectionsCheckingInterval: 1000,
  maxHeaderSize: 8192
}, (req, res) => {
  handle(req, res).catch((e) => {
    warn('request failed: ' + (e && e.message));
    try { send(res, 500, { ok: false }); } catch (e2) { /* the socket is gone */ }
  });
});
server.maxHeadersCount = 64;
server.maxConnections = num('MAX_CONNECTIONS', 2000);
server.on('error', (e) => { warn('server error: ' + e.message); process.exit(1); });

setInterval(() => {
  try { maybeClose(false); } catch (e) { warn('closing the round failed: ' + e.message); }
  if (dirty) saveNow();
}, 60000).unref();

function shutdown(sig) {
  if (stopping) return;
  stopping = true;
  log('received ' + sig + ': saving and stopping');
  server.close();
  const ok = saveNow();
  setTimeout(() => process.exit(ok ? 0 : 1), 300).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
// Anything that reaches here is a bug. The state in memory may be half-updated, so it is not saved; the last save is
// at most a few seconds old, and the restart policy starts the server again from it.
for (const ev of ['uncaughtException', 'unhandledRejection']) {
  process.on(ev, (e) => { warn('fatal ' + ev + ': ' + ((e && e.stack) || e)); process.exit(1); });
}

server.listen(PORT, HOST, () => log('10x Blocker learning server on ' + HOST + ':' + PORT + ', data in ' + DATA_DIR + ', model v' + state.model.version +
  ', round closes at ' + state.config.minReports + ' reports or ' + state.config.maxRoundHours + ' h' + (PROXY_HOPS ? ', behind ' + PROXY_HOPS + ' proxy' : '')));

