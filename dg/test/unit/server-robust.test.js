// The learning server under abuse and accidents: malformed and slow requests, forged proxy headers, one network
// trying to fill a round, docker stop, kill -9 in the middle of writes, and a corrupt state file at start.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net');
const NET = require('../../server/net.js');
const S = require('../../extension/src/core/sites.js');

const SERVER = path.join(__dirname, '../../server/server.js');
const report = (o) => Object.assign({ schema: 4, client: 't', g: null, s: [[0, 0]], sv: S.VERSION, e: [], c: [], a: 0 }, o);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function start(env, dir) {
  dir = dir || fs.mkdtempSync(path.join(os.tmpdir(), 'dgrob-'));
  const port = 19000 + Math.floor(Math.random() * 900);
  const child = spawn(process.execPath, [SERVER], {
    env: Object.assign({}, process.env, { PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir }, env || {}),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const exited = new Promise((r) => child.on('exit', (code, sig) => r({ code, sig })));
  await new Promise((res, rej) => {
    const t = setInterval(() => { if (/learning server on/.test(out)) { clearInterval(t); res(); } }, 20);
    setTimeout(() => { clearInterval(t); rej(new Error('server did not start: ' + out)); }, 5000);
  });
  const base = 'http://127.0.0.1:' + port;
  const post = (body, headers) => fetch(base + '/v1/report', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}), body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { child, dir, port, base, post, exited, log: () => out };
}
function raw(port, text, waitMs) {
  return new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1', () => s.write(text));
    let got = '';
    s.on('data', (d) => { got += d; });
    s.on('close', () => resolve({ got, closed: true }));
    s.on('error', () => resolve({ got, closed: true }));
    setTimeout(() => { s.destroy(); resolve({ got, closed: false }); }, waitMs || 3000);
  });
}

test('addresses: IPv6 counts per /64, IPv4-mapped counts as IPv4, forged X-Forwarded-For entries are ignored', () => {
  assert.equal(NET.addressKey('2001:db8:1:2:aaaa::1'), NET.addressKey('2001:db8:1:2:ffff:1:2:3'));
  assert.notEqual(NET.addressKey('2001:db8:1:2::1'), NET.addressKey('2001:db8:1:3::1'));
  assert.equal(NET.addressKey('::ffff:203.0.113.9'), '203.0.113.9');
  assert.equal(NET.clientAddress('172.18.0.3', '6.6.6.6, 203.0.113.9', 1), '203.0.113.9', 'the proxy-added entry wins');
  assert.equal(NET.clientAddress('172.18.0.3', '', 1), '172.18.0.3', 'no header: the socket address');
  assert.equal(NET.clientAddress('198.51.100.7', '6.6.6.6', 0), '198.51.100.7', 'without a trusted proxy the header is ignored');
});

test('malformed, oversized and slow requests are refused without taking the server down', async () => {
  const s = await start({ HEADERS_TIMEOUT_MS: '800', REQUEST_TIMEOUT_MS: '1200' });
  try {
    const bad = await raw(s.port, 'GET //[ HTTP/1.1\r\nHost: x\r\n\r\n');
    assert.match(bad.got, /^HTTP\/1\.1 400/, 'a URL that does not parse gets a 400');
    const huge = await s.post('{"x":"' + 'a'.repeat(100000) + '"}');
    assert.equal(huge.status, 413);
    const slow = await raw(s.port, 'GET /health HTTP/1.1\r\nHost: x\r\n', 6000); // headers never finish
    assert.equal(slow.closed, true, 'a connection that never finishes its headers is closed');
    assert.equal((await fetch(s.base + '/nope')).status, 404);
    const h = await (await fetch(s.base + '/health')).json();
    assert.equal(h.ok, true);
    assert.equal(s.child.exitCode, null, 'still running');
  } finally { s.child.kill('SIGTERM'); await s.exited; }
});

test('behind a proxy, rotating the forgeable part of X-Forwarded-For does not get around the daily limit', async () => {
  const s = await start({ TRUST_PROXY: '1', REPORTS_PER_DAY: '2', PER_ROUND_PER_ADDRESS: '100', MIN_REPORTS: '1000' });
  try {
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await s.post(report({}), { 'X-Forwarded-For': '10.0.0.' + i + ', 203.0.113.9' })).status);
    assert.deepEqual(codes, [200, 200, 429, 429]);
    assert.equal((await s.post(report({}), { 'X-Forwarded-For': '203.0.113.10' })).status, 200, 'another network is counted on its own');
  } finally { s.child.kill('SIGTERM'); await s.exited; }
});

test('reports are accepted from the extension, never from a website making its visitors post them', async () => {
  const s = await start({ REPORTS_PER_DAY: '100', PER_ROUND_PER_ADDRESS: '100', MIN_REPORTS: '1000' });
  try {
    const pre = (origin) => fetch(s.base + '/v1/report', { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
    const ext = await pre('chrome-extension://abcdefghijklmnopabcdefghijklmnop');
    assert.equal(ext.status, 204);
    assert.equal(ext.headers.get('access-control-allow-origin'), 'chrome-extension://abcdefghijklmnopabcdefghijklmnop');
    const web = await pre('https://evil.example');
    assert.equal(web.headers.get('access-control-allow-origin'), null, 'a browser refuses to let a website post');
    assert.equal((await s.post(report({}), { Origin: 'https://evil.example' })).status, 403);
    assert.equal((await s.post(report({}), { Origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop' })).status, 200);
    const b = await fetch(s.base + '/v1/bundle', { headers: { Origin: 'https://anyone.example' } });
    assert.equal(b.headers.get('access-control-allow-origin'), '*', 'the public bundle stays readable by anyone');
  } finally { s.child.kill('SIGTERM'); await s.exited; }
});

test('one network cannot fill a round on its own', async () => {
  const s = await start({ REPORTS_PER_DAY: '100', PER_ROUND_PER_ADDRESS: '2', MIN_REPORTS: '1000' });
  try {
    const codes = [];
    for (let i = 0; i < 3; i++) codes.push((await s.post(report({}))).status);
    assert.deepEqual(codes, [200, 200, 429]);
    const st = await (await fetch(s.base + '/v1/stats')).json();
    assert.equal(st.currentRound.reports, 2);
  } finally { s.child.kill('SIGTERM'); await s.exited; }
});

test('feedback: only from the extension, length-checked, rate-limited, readable only with the admin token, never public', async () => {
  const TOKEN = 'a'.repeat(30);
  const s = await start({ FEEDBACK_PER_DAY: '4', ADMIN_TOKEN: TOKEN }); // every try counts, refused ones too
  try {
    const fb = (body, origin) => fetch(s.base + '/v1/feedback', { method: 'POST', body: JSON.stringify(body),
      headers: Object.assign({ 'Content-Type': 'application/json' }, origin ? { Origin: origin } : {}) });
    const ext = 'chrome-extension://abcdefghijklmnop';
    assert.equal((await fb({ text: 'please add a dark mode', ver: '1.1.2' }, ext)).status, 200);
    assert.equal((await fb({ text: 'spam' }, 'https://evil.example')).status, 403, 'a website cannot post as its visitors');
    assert.equal((await fb({ text: '   ' }, ext)).status, 400, 'empty');
    assert.equal((await fb({ text: 'x'.repeat(1001) }, ext)).status, 400, 'too long');
    assert.equal((await fb({ text: 'second\u0007one', ver: '<b>' }, ext)).status, 200);
    assert.equal((await fb({ text: 'one too many' }, ext)).status, 429, 'per-network daily limit');
    const pre = await fetch(s.base + '/v1/feedback', { method: 'OPTIONS', headers: { Origin: ext } });
    assert.equal(pre.headers.get('access-control-allow-origin'), ext);

    assert.equal((await fetch(s.base + '/v1/admin/feedback')).status, 403, 'no token, no feedback');
    const got = await (await fetch(s.base + '/v1/admin/feedback', { headers: { Authorization: 'Bearer ' + TOKEN } })).json();
    assert.equal(got.count, 2);
    assert.equal(got.items[0].text, 'second one', 'newest first, control characters removed');
    assert.equal(got.items[0].ver, '', 'a version that is not a version is dropped');
    assert.equal(got.items[1].ver, '1.1.2');
    assert.match(got.items[1].t, /^\d{4}-\d\d-\d\dT\d\d:00Z$/, 'time to the hour only');
    assert.deepEqual(Object.keys(got.items[1]).sort(), ['t', 'text', 'ver'], 'nothing about the sender is stored');
    const txt = await (await fetch(s.base + '/v1/admin/feedback?format=text', { headers: { Authorization: 'Bearer ' + TOKEN } })).text();
    assert.match(txt, /dark mode/);
    for (const pub of ['/v1/bundle', '/v1/stats', '/health']) assert.doesNotMatch(await (await fetch(s.base + pub)).text(), /dark mode/, pub + ' does not show feedback');
    assert.doesNotMatch(s.log(), /dark mode/, 'the text stays out of the logs');
    const close = await fetch(s.base + '/v1/admin/close', { method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN } });
    assert.equal(close.status, 200, 'the round admin endpoint still works');
  } finally { s.child.kill('SIGKILL'); await s.exited; }
});

test('docker stop saves the state; a corrupt state file at start is set aside and the daily backup is used', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dgrob-'));
  let s = await start({ REPORTS_PER_DAY: '100', PER_ROUND_PER_ADDRESS: '100', MIN_REPORTS: '1000' }, dir);
  try { for (let i = 0; i < 3; i++) assert.equal((await s.post(report({}))).status, 200); } catch (e) { s.child.kill('SIGKILL'); throw e; }
  s.child.kill('SIGTERM');
  const ex = await s.exited;
  assert.equal(ex.code, 0, 'clean exit on SIGTERM');
  const st = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
  assert.equal(st.totals.reports, 3, 'reports from the last 2 seconds were saved on the way out');
  const backups = fs.readdirSync(path.join(dir, 'backups'));
  assert.equal(backups.length, 1, 'a dated backup exists');

  fs.writeFileSync(path.join(dir, 'state.json'), '{"model": {"schema": "fs2"}, "trunc');
  s = await start({}, dir);
  try {
    const stats = await (await fetch(s.base + '/v1/stats')).json();
    assert.equal(stats.reports, 3, 'state restored from the backup');
    assert.ok(fs.readdirSync(dir).some((f) => /^state\.corrupt-.*\.json$/.test(f)), 'the corrupt file was kept aside, not overwritten');
    assert.match(s.log(), /could not be read/);
  } finally { s.child.kill('SIGTERM'); await s.exited; }
});

test('kill -9 at random moments under load never leaves an unreadable state file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dgrob-'));
  const env = { REPORTS_PER_DAY: '1000000', PER_ROUND_PER_ADDRESS: '1000000', MIN_REPORTS: '3', MIN_GRADIENTS: '1' };
  let last = 0;
  for (let round = 0; round < 4; round++) {
    const s = await start(env, dir);
    if (/could not be read/.test(s.log())) { s.child.kill('SIGKILL'); assert.fail('start ' + round + ' found an unreadable state'); }
    const until = Date.now() + 300 + Math.floor(Math.random() * 700);
    const inflight = [];
    while (Date.now() < until) {
      inflight.push(s.post(report({ g: [0.1, -0.1, 0.05, 0, 0.2] })).catch(() => null));
      if (inflight.length > 20) await Promise.all(inflight.splice(0));
    }
    s.child.kill('SIGKILL');
    await s.exited;
    await Promise.all(inflight);
    const st = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')); // throws if a write was torn
    assert.ok(st.totals.reports >= last, 'saved progress never goes backwards');
    last = st.totals.reports;
    await sleep(50);
  }
  assert.ok(last > 0, 'some reports were saved along the way');
});
