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
      method,
      headers: { 'Content-Type': 'application/json', cookie },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json(), headers: res.headers };
  };
}
const reg = (c, role, n) => c('POST', '/api/register', { name: `User ${n}`, email: `${n}@t.io`, phone: '9876543210', password: 'password123', role });
const food = { food: 'Rice and dal', servings: 20, area: 'Battala', address: 'Gate 2', hours: 2 };
const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('full flow: post, verify, claim, enforced PIN pickup, stats', async () => {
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
  const claimed = await ngo('POST', `/api/listings/${id}/claim`);
  assert.strictEqual(claimed.status, 200);
  assert.strictEqual(claimed.data.pickup_code, null); // PIN stays secret to donor until handover
  assert.strictEqual((await ngo('POST', `/api/listings/${id}/claim`)).status, 409); // no double claim

  // Wrong PIN rejected
  assert.strictEqual((await ngo('POST', `/api/listings/${id}/pickup`, { code: '0000' })).status, 403);

  // Donor sees PIN and gives it to NGO at handover
  const donorList = await donor('GET', '/api/my/listings');
  const pin = donorList.data.find((x) => x.id === id).claims[0].pickup_code;
  assert.match(pin, /^\d{4}$/);

  assert.strictEqual((await ngo('POST', `/api/listings/${id}/pickup`, { code: pin })).status, 200);
  assert.strictEqual((await ngo('GET', '/api/stats')).data.meals, 20);
});

test('rules: roles, validation, auth, expiry', async () => {
  const donor = client(), ngo = client(), anon = client();
  await reg(donor, 'donor', 'd2'); await reg(ngo, 'receiver', 'r2');
  assert.strictEqual((await ngo('POST', '/api/listings', food)).status, 403);
  assert.strictEqual((await donor('POST', '/api/listings', { ...food, servings: -5 })).status, 400);
  assert.strictEqual((await donor('POST', '/api/listings', { ...food, safety_confirmed: false })).status, 400);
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

test('static, PWA assets, healthcheck, and live SSE updates', async () => {
  for (const p of ['/', '/style.css', '/app.js', '/manifest.webmanifest', '/sw.js', '/icon.svg']) {
    const r = await fetch(base + p);
    assert.strictEqual(r.status, 200, `Expected 200 for ${p}`);
  }
  const health = await fetch(base + '/api/health');
  assert.strictEqual(health.status, 200);
  const hJson = await health.json();
  assert.strictEqual(hJson.ok, true);

  const ac = new AbortController();
  const sseRes = await fetch(base + '/api/events', { signal: ac.signal });
  assert.strictEqual(sseRes.status, 200);
  const reader = sseRes.body.getReader();
  const dec = new TextDecoder();
  assert.match(dec.decode((await reader.read()).value), /event: ready/);

  const donor = client();
  await reg(donor, 'donor', 'd3');
  await donor('POST', '/api/listings', food);
  assert.match(dec.decode((await reader.read()).value), /event: update/);
  ac.abort();
});

test('partial claims, rider assignment, food photo, allergens, ratings, and impact', async () => {
  const donor = client(), ngo1 = client(), ngo2 = client();
  await reg(donor, 'donor', 'd4');
  await reg(ngo1, 'receiver', 'r4');
  await reg(ngo2, 'receiver', 'r5');
  db.prepare("UPDATE users SET verified=1 WHERE email IN ('r4@t.io','r5@t.io')").run();

  const posted = await donor('POST', '/api/listings', {
    ...food,
    servings: 50,
    dietary: 'jain',
    notes: 'Ask warden at gate',
    cooked_at: '7:30 PM',
    allergens: ['dairy', 'nuts'],
    photo_data: tinyPng,
  });
  assert.strictEqual(posted.status, 200);
  assert.strictEqual(posted.data.has_photo, true);
  assert.deepStrictEqual(posted.data.allergens, ['dairy', 'nuts']);
  const id = posted.data.id;

  // Partial claim 20 of 50 by ngo1, then unclaim restores 50
  const c1 = await ngo1('POST', `/api/listings/${id}/claim`, { servings: 20 });
  assert.strictEqual(c1.status, 200);
  assert.strictEqual(c1.data.claimed_servings, 20);
  assert.strictEqual(c1.data.servings, 30);

  // Assign volunteer rider
  assert.strictEqual((await ngo1('POST', `/api/claims/${c1.data.claim_id}/volunteer`, {
    volunteer_name: 'Rakesh Das',
    volunteer_phone: '9876500001',
  })).status, 200);

  assert.strictEqual((await ngo1('POST', `/api/claims/${c1.data.claim_id}/unclaim`)).status, 200);

  // Split 20 + 30 across ngo1 and ngo2
  const b1 = await ngo1('POST', `/api/listings/${id}/claim`, { servings: 20 });
  const b2 = await ngo2('POST', `/api/listings/${id}/claim`, { servings: 30 });
  assert.strictEqual(b1.status, 200);
  assert.strictEqual(b2.status, 200);
  assert.strictEqual(b2.data.servings, 0);

  // Donor confirms batch 1 handover; ngo2 completes batch 2 with PIN
  assert.strictEqual((await donor('POST', `/api/claims/${b1.data.claim_id}/donor-handover`)).status, 200);
  const donorRow = (await donor('GET', '/api/my/listings')).data.find((x) => x.id === id);
  const b2Pin = donorRow.claims.find((c) => c.id === b2.data.claim_id).pickup_code;
  assert.strictEqual((await ngo2('POST', `/api/claims/${b2.data.claim_id}/pickup`, { code: b2Pin })).status, 200);

  // Rate donor
  assert.strictEqual((await ngo2('POST', `/api/listings/${id}/rate`, { stars: 5, comment: 'Fresh and warm' })).status, 200);
  assert.strictEqual((await ngo2('POST', `/api/listings/${id}/rate`, { stars: 4 })).status, 409);

  const impact = await ngo2('GET', '/api/impact');
  assert.strictEqual(impact.status, 200);
  assert.ok(impact.data.topDonors.some((d) => d.name === 'User d4' && d.rating === 5));
  assert.ok(impact.data.topReceivers.some((r) => r.name === 'User r5' && r.meals >= 30));
});

test('NGO verification proof, profile self-service, admin password reset, and audit log', async () => {
  const ngo = client(), admin = client();
  const r = await reg(ngo, 'receiver', 'ngo_prof');
  const uid = r.data.user.id;
  assert.strictEqual((await admin('POST', '/api/login', { email: 'admin@t.io', password: 'adminpass1' })).status, 200);

  // Self-service profile & password update
  const upd = await ngo('POST', '/api/me', {
    name: 'Asha Helper Updated',
    phone: '9988776655',
    alert_areas: ['Battala', 'Dhaleswar'],
    current_password: 'password123',
    new_password: 'newpassword123',
  });
  assert.strictEqual(upd.status, 200);
  assert.strictEqual(upd.data.user.alert_areas, 'Battala,Dhaleswar');

  // NGO submits proof
  const ok = await ngo('POST', '/api/receiver/verification', {
    org_type: 'Registered NGO / Trust',
    reg_number: 'TR/2026/0099',
    org_address: 'Palace Compound, Agartala',
    proof_doc_name: 'cert.png',
    proof_doc_data: tinyPng,
  });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.data.user.verify_status, 'pending_review');

  // Admin approves & resets password, and audit log captures actions
  assert.strictEqual((await admin('POST', `/api/admin/users/${uid}/verify`, { verified: true })).status, 200);
  const reset = await admin('POST', `/api/admin/users/${uid}/reset-password`);
  assert.strictEqual(reset.status, 200);
  assert.strictEqual(reset.data.temp_password.length, 10);

  const audit = await admin('GET', '/api/admin/audit');
  assert.strictEqual(audit.status, 200);
  assert.ok(audit.data.some((a) => a.action === 'approve_ngo' && a.target_id === uid));
  assert.ok(audit.data.some((a) => a.action === 'reset_password' && a.target_id === uid));
});

test('no-login rider pass link and ghost-claim auto-release', async () => {
  const donor = client(), ngo = client(), anon = client();
  await reg(donor, 'donor', 'd5');
  await reg(ngo, 'receiver', 'r6');
  db.prepare("UPDATE users SET verified=1 WHERE email='r6@t.io'").run();

  const posted = await donor('POST', '/api/listings', { ...food, servings: 30, photo_data: tinyPng });
  assert.strictEqual(posted.status, 200);
  const id = posted.data.id;

  // Claim 10 servings with 30 min ETA -> gets pass_token
  const c1 = await ngo('POST', `/api/listings/${id}/claim`, { servings: 10, eta_mins: 30, volunteer_name: 'Vikram', volunteer_phone: '9876543211' });
  assert.strictEqual(c1.status, 200);
  assert.match(c1.data.pass_token, /^[a-f0-9]{32}$/);
  assert.ok(c1.data.pickup_deadline > Date.now());

  // Unauthenticated rider opens /pass/:token and /api/pass/:token
  const page = await fetch(`${base}/pass/${c1.data.pass_token}`);
  assert.strictEqual(page.status, 200);
  const pass = await anon('GET', `/api/pass/${c1.data.pass_token}`);
  assert.strictEqual(pass.status, 200);
  assert.strictEqual(pass.data.pickup_code, undefined);
  assert.strictEqual(pass.data.volunteer_name, 'Vikram');
  const photo = await fetch(`${base}/api/pass/${c1.data.pass_token}/photo`);
  assert.strictEqual(photo.status, 200);

  // Wrong PIN fails, real donor PIN succeeds without login
  assert.strictEqual((await anon('POST', `/api/pass/${c1.data.pass_token}/pickup`, { code: '9999' })).status, 403);
  const dList = await donor('GET', '/api/my/listings');
  const pin1 = dList.data.find((x) => x.id === id).claims[0].pickup_code;
  assert.strictEqual((await anon('POST', `/api/pass/${c1.data.pass_token}/pickup`, { code: pin1 })).status, 200);

  // Claim remaining 20 servings, then simulate expired pickup_deadline -> auto-released
  const c2 = await ngo('POST', `/api/listings/${id}/claim`, { servings: 20 });
  assert.strictEqual(c2.data.servings, 0);
  db.prepare('UPDATE claims SET pickup_deadline=? WHERE id=?').run(Date.now() - 1000, c2.data.claim_id);

  const availAfter = await ngo('GET', '/api/listings');
  const restored = availAfter.data.find((x) => x.id === id);
  assert.ok(restored);
  assert.strictEqual(restored.servings, 20);
});

test('climate stats, impact certificate, and admin JSON backup', async () => {
  const donor = client(), ngo = client(), admin = client();
  await reg(donor, 'donor', 'd6');
  await reg(ngo, 'receiver', 'r7');
  db.prepare("UPDATE users SET verified=1 WHERE email='r7@t.io'").run();
  assert.strictEqual((await admin('POST', '/api/login', { email: 'admin@t.io', password: 'adminpass1' })).status, 200);

  const posted = await donor('POST', '/api/listings', { ...food, servings: 10 });
  const c = await ngo('POST', `/api/listings/${posted.data.id}/claim`);
  const pin = (await donor('GET', '/api/my/listings')).data.find((x) => x.id === posted.data.id).claims[0].pickup_code;
  assert.strictEqual((await ngo('POST', `/api/claims/${c.data.claim_id}/pickup`, { code: pin })).status, 200);

  const s = await ngo('GET', '/api/stats');
  assert.ok(s.data.waste_kg > 0);
  assert.ok(s.data.co2_kg > 0);

  const dCert = await donor('GET', '/api/my/certificate');
  assert.strictEqual(dCert.status, 200);
  assert.strictEqual(dCert.data.meals, 10);
  assert.strictEqual(dCert.data.waste_kg, 4);
  assert.strictEqual(dCert.data.co2_kg, 10);
  assert.match(dCert.data.certificate_id, /^PB-D\d+-\d{4}$/);

  const rCert = await ngo('GET', '/api/my/certificate');
  assert.strictEqual(rCert.status, 200);
  assert.strictEqual(rCert.data.meals, 10);
  assert.strictEqual((await admin('GET', '/api/my/certificate')).status, 403);

  // Non-admin cannot download backup
  assert.strictEqual((await ngo('GET', '/api/admin/backup')).status, 403);

  // Admin downloads sanitized JSON backup
  const bk = await admin('GET', '/api/admin/backup');
  assert.strictEqual(bk.status, 200);
  assert.match(bk.headers.get('content-disposition') || '', /plateback-backup-/);
  assert.ok(Array.isArray(bk.data.users) && bk.data.users.every((u) => u.pw === undefined));
  assert.ok(Array.isArray(bk.data.listings));
  assert.ok(Array.isArray(bk.data.claims));
  assert.ok(bk.data.audit_logs.some((a) => a.action === 'backup_export'));
});
