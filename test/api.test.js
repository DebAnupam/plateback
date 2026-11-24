const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { open } = require('../src/db');
const { createUser } = require('../src/auth');
const { createServer } = require('../server');

let server, base, db;
before(async () => {
  db = open(':memory:');
  createUser(db, { name: 'Admin', email: 'admin@t.io', password: 'adminpass1', role: 'admin', verified: 1 });
  server = createServer(db);
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

function client() {
  let cookie = '';
  return async (method, path, body) => {
    const res = await fetch(base + path, {
      method, headers: { 'Content-Type': 'application/json', cookie },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json() };
  };
}
const reg = (c, role, n) => c('POST', '/api/register', { name: `User ${n}`, email: `${n}@t.io`, phone: '9876543210', password: 'password123', role });
const food = { food: 'Rice and dal', servings: 20, area: 'Battala', address: 'Gate 2', hours: 2 };

test('full flow: post, verify, claim, pickup, stats', async () => {
  const donor = client(), ngo = client(), admin = client();
  assert.strictEqual((await reg(donor, 'donor', 'd1')).status, 200);
  assert.strictEqual((await reg(ngo, 'receiver', 'r1')).status, 200);
  const posted = await donor('POST', '/api/listings', food);
  assert.strictEqual(posted.status, 200);
  const id = posted.data.id;

  // unverified receiver can see listings (no address) but cannot claim
  const seen = await ngo('GET', '/api/listings');
  assert.strictEqual(seen.data[0].address, null);
  assert.strictEqual((await ngo('POST', `/api/listings/${id}/claim`)).status, 403);

  assert.strictEqual((await admin('POST', '/api/login', { email: 'admin@t.io', password: 'adminpass1' })).status, 200);
  const pending = await admin('GET', '/api/admin/users');
  await admin('POST', `/api/admin/users/${pending.data[0].id}/verify`, { verified: true });

  assert.strictEqual((await ngo('GET', '/api/listings')).data[0].address, 'Gate 2');
  assert.strictEqual((await ngo('POST', `/api/listings/${id}/claim`)).status, 200);
  assert.strictEqual((await ngo('POST', `/api/listings/${id}/claim`)).status, 409); // no double claim
  assert.strictEqual((await ngo('POST', `/api/listings/${id}/pickup`)).status, 200);
  assert.strictEqual((await ngo('GET', '/api/stats')).data.meals, 20);
});

test('rules: roles, validation, auth, expiry', async () => {
  const donor = client(), ngo = client(), anon = client();
  await reg(donor, 'donor', 'd2'); await reg(ngo, 'receiver', 'r2');
  assert.strictEqual((await ngo('POST', '/api/listings', food)).status, 403);
  assert.strictEqual((await donor('POST', '/api/listings', { ...food, servings: -5 })).status, 400);
  assert.strictEqual((await anon('GET', '/api/listings')).status, 401);
  assert.strictEqual((await reg(client(), 'donor', 'd2')).status, 409);
  assert.strictEqual((await anon('POST', '/api/login', { email: 'd2@t.io', password: 'nope' })).status, 401);
  assert.strictEqual((await reg(client(), 'admin', 'x')).status, 400);

  const l = await donor('POST', '/api/listings', food);
  db.prepare('UPDATE listings SET expires=? WHERE id=?').run(Date.now() - 1000, l.data.id);
  db.prepare('UPDATE users SET verified=1 WHERE email=?').run('r2@t.io');
  assert.strictEqual((await ngo('POST', `/api/listings/${l.data.id}/claim`)).status, 409); // expired
  const mine = await donor('GET', '/api/my/listings');
  assert.strictEqual(mine.data.find((x) => x.id === l.data.id).status, 'expired');
});

test('static assets and live SSE updates', async () => {
  const html = await fetch(base + '/');
  assert.strictEqual(html.status, 200);
  const css = await fetch(base + '/style.css');
  assert.strictEqual(css.status, 200);
  const js = await fetch(base + '/app.js');
  assert.strictEqual(js.status, 200);

  const ac = new AbortController();
  const sseRes = await fetch(base + '/api/events', { signal: ac.signal });
  assert.strictEqual(sseRes.status, 200);
  const reader = sseRes.body.getReader();
  const dec = new TextDecoder();
  const first = dec.decode((await reader.read()).value);
  assert.match(first, /event: ready/);

  const donor = client();
  await reg(donor, 'donor', 'd3');
  await donor('POST', '/api/listings', food);
  const second = dec.decode((await reader.read()).value);
  assert.match(second, /event: update/);
  ac.abort();
});
