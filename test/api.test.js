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

test('dietary tags, pickup PIN, unclaim, ratings, and impact leaderboard', async () => {
  const donor = client(), ngo1 = client(), ngo2 = client();
  await reg(donor, 'donor', 'd4');
  await reg(ngo1, 'receiver', 'r4');
  await reg(ngo2, 'receiver', 'r5');
  db.prepare("UPDATE users SET verified=1 WHERE email IN ('r4@t.io','r5@t.io')").run();

  // Invalid dietary tag rejected
  assert.strictEqual((await donor('POST', '/api/listings', { ...food, dietary: 'invalid' })).status, 400);

  const posted = await donor('POST', '/api/listings', { ...food, dietary: 'jain', notes: 'Ask warden at gate' });
  assert.strictEqual(posted.status, 200);
  assert.strictEqual(posted.data.dietary, 'jain');
  assert.strictEqual(posted.data.notes, 'Ask warden at gate');
  assert.strictEqual(posted.data.pickup_code, null);
  const id = posted.data.id;

  // Unclaimed browse should not leak donor phone or pickup PIN
  const avail = await ngo1('GET', '/api/listings');
  const item = avail.data.find((x) => x.id === id);
  assert.strictEqual(item.donor_phone, null);
  assert.strictEqual(item.pickup_code, null);

  // Claim generates 4-digit PIN and shares contact, then unclaim releases it
  const claimed1 = await ngo1('POST', `/api/listings/${id}/claim`);
  assert.strictEqual(claimed1.status, 200);
  assert.match(claimed1.data.pickup_code, /^\d{4}$/);
  assert.strictEqual(claimed1.data.donor_phone, '9876543210');

  assert.strictEqual((await ngo1('POST', `/api/listings/${id}/unclaim`)).status, 200);

  // Another NGO can now claim, pick up, and rate
  const claimed2 = await ngo2('POST', `/api/listings/${id}/claim`);
  assert.strictEqual(claimed2.status, 200);
  assert.strictEqual((await ngo2('POST', `/api/listings/${id}/pickup`)).status, 200);

  assert.strictEqual((await ngo1('POST', `/api/listings/${id}/rate`, { stars: 5 })).status, 409); // wrong NGO
  assert.strictEqual((await ngo2('POST', `/api/listings/${id}/rate`, { stars: 5, comment: 'Fresh and warm' })).status, 200);
  assert.strictEqual((await ngo2('POST', `/api/listings/${id}/rate`, { stars: 4 })).status, 409); // duplicate rating

  const impact = await ngo2('GET', '/api/impact');
  assert.strictEqual(impact.status, 200);
  assert.ok(impact.data.topDonors.some((d) => d.name === 'User d4' && d.rating === 5));
  assert.ok(impact.data.topReceivers.some((r) => r.name === 'User r5'));
  assert.ok(impact.data.byArea.some((a) => a.area === 'Battala' && a.meals >= 20));
});

test('NGO verification proof submission, document access, and admin review feedback', async () => {
  const ngo = client(), other = client(), admin = client();
  await reg(ngo, 'receiver', 'ngo_proof');
  await reg(other, 'receiver', 'ngo_other');
  assert.strictEqual((await admin('POST', '/api/login', { email: 'admin@t.io', password: 'adminpass1' })).status, 200);

  // Reject unsafe/invalid document MIME types (e.g. SVG or HTML)
  const bad = await ngo('POST', '/api/receiver/verification', {
    org_type: 'Registered NGO / Trust',
    reg_number: 'TR/2025/001',
    org_address: 'Battala Main Road, Agartala',
    proof_doc_name: 'bad.svg',
    proof_doc_data: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
  });
  assert.strictEqual(bad.status, 400);

  // Valid PNG proof submission
  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const ok = await ngo('POST', '/api/receiver/verification', {
    org_type: 'Registered NGO / Trust',
    reg_number: 'TR/2025/0099',
    org_address: 'Palace Compound, Agartala',
    proof_url: 'https://ngodarpan.gov.in',
    org_about: 'Serving 50 evening meals daily',
    proof_doc_name: 'cert.png',
    proof_doc_data: tinyPng,
  });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.data.user.verify_status, 'pending_review');
  assert.strictEqual(ok.data.user.has_proof_doc, 1);

  const uid = ok.data.user.id;
  // Unrelated receiver cannot view another NGO's uploaded certificate
  const otherGet = await fetch(`${base}/api/users/${uid}/proof`, { headers: { cookie: '' } });
  assert.strictEqual(otherGet.status, 401);

  // Admin lists users and fetches proof document
  const list = await admin('GET', '/api/admin/users');
  const entry = list.data.find((u) => u.id === uid);
  assert.strictEqual(entry.reg_number, 'TR/2025/0099');
  assert.strictEqual(entry.has_proof_doc, 1);

  // Admin requests changes with feedback
  const reqChg = await admin('POST', `/api/admin/users/${uid}/verify`, {
    verified: false,
    admin_note: 'Please include seal on certificate',
  });
  assert.strictEqual(reqChg.status, 200);
  assert.strictEqual(reqChg.data.verify_status, 'changes_requested');

  const meAfter = await ngo('GET', '/api/me');
  assert.strictEqual(meAfter.data.user.admin_note, 'Please include seal on certificate');

  // Admin approves NGO
  const app = await admin('POST', `/api/admin/users/${uid}/verify`, { verified: true });
  assert.strictEqual(app.status, 200);
  assert.strictEqual(app.data.verify_status, 'approved');
});
