const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { open } = require('./src/db');
const auth = require('./src/auth');

const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const DIETARY = new Set(['veg', 'nonveg', 'jain', 'packaged']);
const ORG_TYPES = new Set(['Registered NGO / Trust', 'Charitable Society', 'Student Volunteer Club', 'Community Kitchen / Shelter']);
const PROOF_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);
// Approximate centres, used as defaults. Donors can fine-tune by clicking the map.
const AREAS = {
  'Battala': [23.8483, 91.2792], 'Krishnanagar': [23.8365, 91.2820], 'Palace Compound': [23.8372, 91.2823],
  'Dhaleswar': [23.8215, 91.2985], 'Kunjaban': [23.8470, 91.2900], 'Melarmath': [23.8330, 91.2735],
};
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (s, m) => { throw new HttpError(s, m); };

const str = (v, min, max, label) => {
  if (typeof v !== 'string' || v.trim().length < min || v.trim().length > max) fail(400, `${label} must be ${min} to ${max} characters`);
  return v.trim();
};
const num = (v, min, max, label) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) fail(400, `${label} must be a number between ${min} and ${max}`);
  return n;
};
const parseProof = (body, required = false) => {
  const hasAny = body.org_type || body.reg_number || body.org_address || body.proof_url || body.org_about || body.proof_doc_data;
  if (!hasAny && !required) return {};
  const org_type = body.org_type ? String(body.org_type).trim() : null;
  if (org_type && !ORG_TYPES.has(org_type)) fail(400, 'Choose a valid organisation type');
  if (required && !org_type) fail(400, 'Choose an organisation type');
  const reg_number = body.reg_number && String(body.reg_number).trim()
    ? str(String(body.reg_number), 2, 80, 'Registration / Darpan ID')
    : (required ? fail(400, 'Registration / Darpan ID is required') : null);
  const org_address = body.org_address && String(body.org_address).trim()
    ? str(String(body.org_address), 5, 200, 'Organisation address')
    : (required ? fail(400, 'Organisation address is required') : null);
  let proof_url = null;
  if (body.proof_url && String(body.proof_url).trim()) {
    proof_url = str(String(body.proof_url), 8, 240, 'Website or social link');
    if (!/^https?:\/\/[^/\s]+/i.test(proof_url)) fail(400, 'Website or social link must start with http:// or https://');
  }
  const org_about = body.org_about && String(body.org_about).trim()
    ? str(String(body.org_about), 4, 300, 'Mission summary')
    : null;

  let proof_doc_name = null, proof_doc_mime = null, proof_doc_data = null;
  if (body.proof_doc_data) {
    const m = /^data:(image\/png|image\/jpeg|image\/webp|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.proof_doc_data));
    if (!m || !PROOF_MIMES.has(m[1])) fail(400, 'Proof document must be a PNG, JPG, WEBP image or PDF');
    const bytes = Buffer.from(m[2], 'base64');
    if (!bytes.length || bytes.length > 750 * 1024) fail(400, 'Proof document must be under 750 KB');
    proof_doc_mime = m[1];
    proof_doc_data = String(body.proof_doc_data);
    proof_doc_name = str(String(body.proof_doc_name || 'certificate'), 1, 120, 'Document filename');
  }
  return {
    org_type, reg_number, org_address, proof_url, org_about,
    proof_doc_name, proof_doc_mime, proof_doc_data,
    proof_updated_at: Date.now(),
  };
};

function createServer(db) {
  const routes = [];
  const route = (m, p, h) => routes.push([m, new RegExp('^' + p.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), h]);
  const attempts = new Map();
  const sseClients = new Set();
  const broadcast = (event, data = {}) => {
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of sseClients) {
      try { c.write(msg); } catch { sseClients.delete(c); }
    }
  };

  const toView = (l, showAddress, showHandover = false) => ({
    id: l.id, food: l.food, servings: l.servings, area: l.area, lat: l.lat, lng: l.lng,
    address: showAddress ? l.address : null, donor: l.donor_name, receiver: l.receiver_name || null,
    expires: l.expires, created: l.created,
    dietary: l.dietary || 'veg',
    notes: l.notes || null,
    donor_rating: l.donor_rating ?? null,
    donor_rating_count: l.donor_rating_count || 0,
    rating: l.rating_stars ? { stars: l.rating_stars, comment: l.rating_comment || '' } : null,
    pickup_code: showHandover ? (l.pickup_code || null) : null,
    donor_phone: showHandover ? (l.donor_phone || null) : null,
    receiver_phone: showHandover ? (l.receiver_phone || null) : null,
    status: l.status === 'available' && l.expires < Date.now() ? 'expired' : l.status,
  });
  const BASE = `SELECT l.*, d.name donor_name, d.phone donor_phone, r.name receiver_name, r.phone receiver_phone,
    rt.stars rating_stars, rt.comment rating_comment,
    (SELECT ROUND(AVG(stars), 1) FROM ratings WHERE donor_id=l.donor_id) donor_rating,
    (SELECT COUNT(*) FROM ratings WHERE donor_id=l.donor_id) donor_rating_count
    FROM listings l
    JOIN users d ON d.id=l.donor_id LEFT JOIN users r ON r.id=l.receiver_id
    LEFT JOIN ratings rt ON rt.listing_id=l.id`;
  const need = (u, ...roles) => { if (!u) fail(401, 'Please log in'); if (!roles.includes(u.role)) fail(403, 'Not allowed for your role'); };

  route('GET', '/api/areas', () => AREAS);
  route('GET', '/api/stats', () => {
    const now = Date.now();
    const meals = db.prepare("SELECT COALESCE(SUM(servings),0) n FROM listings WHERE status='picked'").get().n;
    const live = db.prepare("SELECT COUNT(*) n FROM listings WHERE status='available' AND expires>?").get(now).n;
    const donors = db.prepare("SELECT COUNT(DISTINCT donor_id) n FROM listings").get().n;
    const pickups = db.prepare("SELECT COUNT(*) n FROM listings WHERE status='picked'").get().n;
    return { meals, live, donors, pickups };
  });
  route('GET', '/api/impact', () => {
    const now = Date.now();
    const topDonors = db.prepare(`
      SELECT u.name, COUNT(l.id) pickups, COALESCE(SUM(l.servings),0) meals,
        (SELECT ROUND(AVG(stars),1) FROM ratings WHERE donor_id=u.id) rating,
        (SELECT COUNT(*) FROM ratings WHERE donor_id=u.id) rating_count
      FROM users u JOIN listings l ON l.donor_id=u.id
      WHERE l.status='picked'
      GROUP BY u.id ORDER BY meals DESC LIMIT 5
    `).all();
    const topReceivers = db.prepare(`
      SELECT u.name, COUNT(l.id) pickups, COALESCE(SUM(l.servings),0) meals
      FROM users u JOIN listings l ON l.receiver_id=u.id
      WHERE l.status='picked'
      GROUP BY u.id ORDER BY meals DESC LIMIT 5
    `).all();
    const byArea = db.prepare(`
      SELECT area,
        COALESCE(SUM(CASE WHEN status='picked' THEN servings ELSE 0 END),0) meals,
        COALESCE(SUM(CASE WHEN status='available' AND expires>? THEN 1 ELSE 0 END),0) live
      FROM listings GROUP BY area ORDER BY meals DESC, live DESC
    `).all(now);
    return { topDonors, topReceivers, byArea };
  });
  route('GET', '/api/me', ({ user }) => ({ user }));

  route('POST', '/api/register', ({ body, res }) => {
    const role = body.role;
    if (!['donor', 'receiver'].includes(role)) fail(400, 'Choose donor or receiver');
    const name = str(body.name, 2, 80, 'Name');
    const email = str(body.email, 5, 120, 'Email').toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, 'Enter a valid email');
    const phone = str(body.phone || '', 10, 15, 'Phone number');
    const password = str(body.password, 8, 100, 'Password');
    const proof = role === 'receiver' ? parseProof(body, false) : {};
    let id;
    try { id = auth.createUser(db, { name, email, phone, password, role, verified: role === 'donor' ? 1 : 0, ...proof }); }
    catch (e) { if (/UNIQUE/.test(e.message)) fail(409, 'That email is already registered'); throw e; }
    setSession(res, auth.createSession(db, id));
    return { user: auth.getPublicUser(db, id) };
  });

  route('POST', '/api/login', ({ body, res, req }) => {
    const ip = req.socket.remoteAddress, a = attempts.get(ip) || { n: 0, t: Date.now() };
    if (Date.now() - a.t > 15 * 60000) { a.n = 0; a.t = Date.now(); }
    if (a.n >= 10) fail(429, 'Too many attempts. Try again in a few minutes');
    const u = db.prepare('SELECT * FROM users WHERE email=?').get(String(body.email || '').toLowerCase());
    if (!u || !auth.checkPw(String(body.password || ''), u.pw)) { a.n++; attempts.set(ip, a); fail(401, 'Wrong email or password'); }
    attempts.delete(ip);
    setSession(res, auth.createSession(db, u.id));
    return { user: auth.getPublicUser(db, u.id) };
  });
  route('POST', '/api/receiver/verification', ({ user, body }) => {
    need(user, 'receiver');
    const p = parseProof(body, true);
    const nextStatus = user.verified ? 'approved' : 'pending_review';
    db.prepare(`UPDATE users SET
      org_type=?, reg_number=?, org_address=?, proof_url=?, org_about=?,
      proof_doc_name=COALESCE(?, proof_doc_name),
      proof_doc_mime=COALESCE(?, proof_doc_mime),
      proof_doc_data=COALESCE(?, proof_doc_data),
      verify_status=?, admin_note=NULL, proof_updated_at=?
      WHERE id=?`)
      .run(
        p.org_type, p.reg_number, p.org_address, p.proof_url, p.org_about,
        p.proof_doc_name, p.proof_doc_mime, p.proof_doc_data,
        nextStatus, p.proof_updated_at, user.id
      );
    broadcast('update', { type: 'user', action: 'proof_submitted' });
    return { user: auth.getPublicUser(db, user.id) };
  });
  route('GET', '/api/users/:id/proof', ({ user, params, res }) => {
    if (!user) fail(401, 'Please log in');
    if (user.role !== 'admin' && user.id !== Number(params.id)) fail(403, 'Not allowed');
    const row = db.prepare('SELECT proof_doc_name, proof_doc_mime, proof_doc_data FROM users WHERE id=?').get(params.id);
    if (!row || !row.proof_doc_data || !PROOF_MIMES.has(row.proof_doc_mime)) fail(404, 'No proof document uploaded');
    const idx = row.proof_doc_data.indexOf(',');
    const buf = Buffer.from(row.proof_doc_data.slice(idx + 1), 'base64');
    res.writeHead(200, {
      'Content-Type': row.proof_doc_mime,
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, no-store',
    });
    res.end(buf);
  });
  route('POST', '/api/logout', ({ req, res }) => {
    const t = cookie(req).sid; if (t) auth.destroySession(db, t);
    res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    return { ok: true };
  });

  // Browse live listings. Exact pickup address is only shown to verified receivers.
  route('GET', '/api/listings', ({ user }) => {
    need(user, 'receiver', 'admin', 'donor');
    const show = user.role === 'admin' || (user.role === 'receiver' && user.verified);
    return db.prepare(BASE + " WHERE l.status='available' AND l.expires>? ORDER BY l.expires").all(Date.now()).map((l) => toView(l, show));
  });
  route('POST', '/api/listings', ({ user, body }) => {
    need(user, 'donor');
    const area = body.area; if (!AREAS[area]) fail(400, 'Choose a valid area');
    const food = str(body.food, 2, 120, 'Food description');
    const servings = Math.round(num(body.servings, 1, 1000, 'Servings'));
    const address = str(body.address, 2, 160, 'Pickup spot');
    const hours = num(body.hours, 0.5, 12, 'Hours');
    const dietary = body.dietary ? String(body.dietary) : 'veg';
    if (!DIETARY.has(dietary)) fail(400, 'Choose a valid dietary tag');
    const notes = body.notes && String(body.notes).trim() ? str(String(body.notes), 1, 200, 'Pickup notes') : null;
    const lat = body.lat == null ? AREAS[area][0] : num(body.lat, -90, 90, 'Latitude');
    const lng = body.lng == null ? AREAS[area][1] : num(body.lng, -180, 180, 'Longitude');
    const r = db.prepare('INSERT INTO listings(donor_id,food,servings,area,address,lat,lng,expires,created,dietary,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .run(user.id, food, servings, area, address, lat, lng, Date.now() + hours * 3600000, Date.now(), dietary, notes);
    broadcast('update', { type: 'listing', action: 'created', area, food, servings });
    return toView(db.prepare(BASE + ' WHERE l.id=?').get(Number(r.lastInsertRowid)), true, false);
  });
  route('GET', '/api/my/listings', ({ user }) => {
    need(user, 'donor');
    return db.prepare(BASE + ' WHERE l.donor_id=? ORDER BY l.id DESC').all(user.id).map((l) => toView(l, true, Boolean(l.receiver_id)));
  });
  route('GET', '/api/my/claims', ({ user }) => {
    need(user, 'receiver');
    return db.prepare(BASE + ' WHERE l.receiver_id=? ORDER BY l.claimed_at DESC').all(user.id).map((l) => toView(l, true, true));
  });

  route('POST', '/api/listings/:id/claim', ({ user, params }) => {
    need(user, 'receiver');
    if (!user.verified) fail(403, 'Your organisation is waiting for admin approval');
    const code = String(crypto.randomInt(1000, 10000));
    // One atomic UPDATE: only one receiver can win, and expired food can't be claimed.
    const r = db.prepare("UPDATE listings SET status='claimed',receiver_id=?,claimed_at=?,pickup_code=? WHERE id=? AND status='available' AND expires>?")
      .run(user.id, Date.now(), code, params.id, Date.now());
    if (!r.changes) fail(409, 'This listing was just claimed or has expired');
    const row = db.prepare(BASE + ' WHERE l.id=?').get(params.id);
    broadcast('update', { type: 'listing', action: 'claimed', area: row.area, food: row.food });
    return toView(row, true, true);
  });
  route('POST', '/api/listings/:id/unclaim', ({ user, params }) => {
    need(user, 'receiver');
    const r = db.prepare("UPDATE listings SET status='available',receiver_id=NULL,claimed_at=NULL,pickup_code=NULL WHERE id=? AND receiver_id=? AND status='claimed' AND expires>?")
      .run(params.id, user.id, Date.now());
    if (!r.changes) fail(409, 'Cannot release this claim');
    broadcast('update', { type: 'listing', action: 'released' });
    return { ok: true };
  });
  route('POST', '/api/listings/:id/pickup', ({ user, params }) => {
    need(user, 'receiver');
    const r = db.prepare("UPDATE listings SET status='picked',picked_at=? WHERE id=? AND receiver_id=? AND status='claimed'")
      .run(Date.now(), params.id, user.id);
    if (!r.changes) fail(409, 'Nothing to mark as picked up');
    broadcast('update', { type: 'listing', action: 'picked' });
    return { ok: true };
  });
  route('POST', '/api/listings/:id/rate', ({ user, params, body }) => {
    need(user, 'receiver');
    const stars = Math.round(num(body.stars, 1, 5, 'Rating'));
    const comment = body.comment && String(body.comment).trim() ? str(String(body.comment), 1, 240, 'Feedback') : null;
    const l = db.prepare('SELECT id, donor_id, receiver_id, status FROM listings WHERE id=?').get(params.id);
    if (!l || l.receiver_id !== user.id || l.status !== 'picked') fail(409, 'Only completed pickups you claimed can be rated');
    try {
      db.prepare('INSERT INTO ratings(listing_id,donor_id,receiver_id,stars,comment,created) VALUES(?,?,?,?,?,?)')
        .run(l.id, l.donor_id, user.id, stars, comment, Date.now());
    } catch (e) {
      if (/UNIQUE/.test(e.message)) fail(409, 'You already rated this pickup');
      throw e;
    }
    broadcast('update', { type: 'rating', action: 'created' });
    return { ok: true, stars, comment };
  });
  route('POST', '/api/listings/:id/cancel', ({ user, params }) => {
    need(user, 'donor');
    const r = db.prepare("UPDATE listings SET status='cancelled' WHERE id=? AND donor_id=? AND status='available'").run(params.id, user.id);
    if (!r.changes) fail(409, 'Only unclaimed listings can be cancelled');
    broadcast('update', { type: 'listing', action: 'cancelled' });
    return { ok: true };
  });

  route('GET', '/api/admin/users', ({ user }) => {
    need(user, 'admin');
    return db.prepare(`SELECT ${auth.USER_FIELDS}, u.created FROM users u WHERE u.role='receiver' ORDER BY u.verified, u.proof_updated_at DESC, u.id DESC`).all();
  });
  route('POST', '/api/admin/users/:id/verify', ({ user, params, body }) => {
    need(user, 'admin');
    const verified = body.verified ? 1 : 0;
    const note = body.admin_note && String(body.admin_note).trim()
      ? str(String(body.admin_note), 2, 240, 'Admin note')
      : null;
    const status = verified ? 'approved' : (note ? 'changes_requested' : 'unverified');
    db.prepare("UPDATE users SET verified=?, verify_status=?, admin_note=? WHERE id=? AND role='receiver'")
      .run(verified, status, note, params.id);
    broadcast('update', { type: 'user', action: 'verified' });
    return { ok: true, verify_status: status };
  });
  route('GET', '/api/admin/listings', ({ user }) => {
    need(user, 'admin');
    return db.prepare(BASE + ' ORDER BY l.id DESC LIMIT 200').all().map((l) => toView(l, true));
  });
  route('DELETE', '/api/admin/listings/:id', ({ user, params }) => {
    need(user, 'admin');
    db.prepare("UPDATE listings SET status='cancelled' WHERE id=? AND status IN ('available','claimed')").run(params.id);
    broadcast('update', { type: 'listing', action: 'removed' });
    return { ok: true };
  });

  function cookie(req) {
    return Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0]));
  }
  function setSession(res, token) {
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${auth.WEEK / 1000}${secure}`);
  }
  const send = (res, status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  };
  const readBody = (req) => new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 1200000) { reject(new HttpError(413, 'Request too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks)) : {}); } catch { reject(new HttpError(400, 'Invalid JSON')); } });
  });

  const heartbeat = setInterval(() => {
    for (const c of sseClients) {
      try { c.write(': ping\n\n'); } catch { sseClients.delete(c); }
    }
  }, 25000);
  heartbeat.unref();

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    const url = new URL(req.url, 'http://x');
    try {
      if (url.pathname === '/api/events' && req.method === 'GET') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive',
        });
        res.write('event: ready\ndata: {}\n\n');
        sseClients.add(res);
        req.on('close', () => sseClients.delete(res));
        return;
      }
      if (url.pathname.startsWith('/api/')) {
        for (const [m, re, h] of routes) {
          const match = m === req.method && re.exec(url.pathname);
          if (!match) continue;
          if (m !== 'GET' && !(req.headers['content-type'] || '').includes('application/json')) fail(415, 'Send JSON');
          const body = m === 'GET' ? {} : await readBody(req);
          const user = auth.userFromToken(db, cookie(req).sid);
          const out = await h({ req, res, user, body, params: match.groups || {} });
          if (!res.writableEnded) return send(res, 200, out);
          return;
        }
        fail(404, 'Not found');
      }
      const file = path.normalize(path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
      if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || !fs.statSync(file).isFile()) fail(404, 'Not found');
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    } catch (e) {
      if (!(e instanceof HttpError)) console.error(e);
      if (url.pathname.startsWith('/api/')) return send(res, e.status || 500, { error: e.status ? e.message : 'Server error' });
      res.writeHead(e.status || 500, { 'Content-Type': 'text/plain' }); res.end(e.status ? e.message : 'Server error');
    }
  });
  server.on('close', () => {
    clearInterval(heartbeat);
    for (const c of sseClients) { try { c.end(); } catch {} }
    sseClients.clear();
  });
  return server;
}

module.exports = { createServer };

if (require.main === module) {
  fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
  const db = open(process.env.DB_FILE || path.join(__dirname, 'data', 'plateback.db'));
  const port = process.env.PORT || 3000;
  createServer(db).listen(port, () => console.log(`Plateback running at http://localhost:${port}`));
}
