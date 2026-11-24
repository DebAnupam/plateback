const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { open } = require('./src/db');
const auth = require('./src/auth');

const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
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

  const toView = (l, showAddress) => ({
    id: l.id, food: l.food, servings: l.servings, area: l.area, lat: l.lat, lng: l.lng,
    address: showAddress ? l.address : null, donor: l.donor_name, receiver: l.receiver_name || null,
    expires: l.expires, created: l.created,
    status: l.status === 'available' && l.expires < Date.now() ? 'expired' : l.status,
  });
  const BASE = `SELECT l.*, d.name donor_name, r.name receiver_name FROM listings l
    JOIN users d ON d.id=l.donor_id LEFT JOIN users r ON r.id=l.receiver_id`;
  const need = (u, ...roles) => { if (!u) fail(401, 'Please log in'); if (!roles.includes(u.role)) fail(403, 'Not allowed for your role'); };

  route('GET', '/api/areas', () => AREAS);
  route('GET', '/api/stats', () => {
    const now = Date.now();
    const meals = db.prepare("SELECT COALESCE(SUM(servings),0) n FROM listings WHERE status='picked'").get().n;
    const live = db.prepare("SELECT COUNT(*) n FROM listings WHERE status='available' AND expires>?").get(now).n;
    const donors = db.prepare("SELECT COUNT(DISTINCT donor_id) n FROM listings").get().n;
    return { meals, live, donors };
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
    let id;
    try { id = auth.createUser(db, { name, email, phone, password, role, verified: role === 'donor' ? 1 : 0 }); }
    catch (e) { if (/UNIQUE/.test(e.message)) fail(409, 'That email is already registered'); throw e; }
    setSession(res, auth.createSession(db, id));
    return { user: db.prepare('SELECT id,name,email,phone,role,verified FROM users WHERE id=?').get(id) };
  });

  route('POST', '/api/login', ({ body, res, req }) => {
    const ip = req.socket.remoteAddress, a = attempts.get(ip) || { n: 0, t: Date.now() };
    if (Date.now() - a.t > 15 * 60000) { a.n = 0; a.t = Date.now(); }
    if (a.n >= 10) fail(429, 'Too many attempts. Try again in a few minutes');
    const u = db.prepare('SELECT * FROM users WHERE email=?').get(String(body.email || '').toLowerCase());
    if (!u || !auth.checkPw(String(body.password || ''), u.pw)) { a.n++; attempts.set(ip, a); fail(401, 'Wrong email or password'); }
    attempts.delete(ip);
    setSession(res, auth.createSession(db, u.id));
    return { user: { id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, verified: u.verified } };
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
    const lat = body.lat == null ? AREAS[area][0] : num(body.lat, -90, 90, 'Latitude');
    const lng = body.lng == null ? AREAS[area][1] : num(body.lng, -180, 180, 'Longitude');
    const r = db.prepare('INSERT INTO listings(donor_id,food,servings,area,address,lat,lng,expires,created) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(user.id, food, servings, area, address, lat, lng, Date.now() + hours * 3600000, Date.now());
    broadcast('update', { type: 'listing', action: 'created' });
    return toView(db.prepare(BASE + ' WHERE l.id=?').get(Number(r.lastInsertRowid)), true);
  });
  route('GET', '/api/my/listings', ({ user }) => {
    need(user, 'donor');
    return db.prepare(BASE + ' WHERE l.donor_id=? ORDER BY l.id DESC').all(user.id).map((l) => toView(l, true));
  });
  route('GET', '/api/my/claims', ({ user }) => {
    need(user, 'receiver');
    return db.prepare(BASE + ' WHERE l.receiver_id=? ORDER BY l.claimed_at DESC').all(user.id).map((l) => toView(l, true));
  });

  route('POST', '/api/listings/:id/claim', ({ user, params }) => {
    need(user, 'receiver');
    if (!user.verified) fail(403, 'Your organisation is waiting for admin approval');
    // One atomic UPDATE: only one receiver can win, and expired food can't be claimed.
    const r = db.prepare("UPDATE listings SET status='claimed',receiver_id=?,claimed_at=? WHERE id=? AND status='available' AND expires>?")
      .run(user.id, Date.now(), params.id, Date.now());
    if (!r.changes) fail(409, 'This listing was just claimed or has expired');
    broadcast('update', { type: 'listing', action: 'claimed' });
    return toView(db.prepare(BASE + ' WHERE l.id=?').get(params.id), true);
  });
  route('POST', '/api/listings/:id/pickup', ({ user, params }) => {
    need(user, 'receiver');
    const r = db.prepare("UPDATE listings SET status='picked',picked_at=? WHERE id=? AND receiver_id=? AND status='claimed'")
      .run(Date.now(), params.id, user.id);
    if (!r.changes) fail(409, 'Nothing to mark as picked up');
    broadcast('update', { type: 'listing', action: 'picked' });
    return { ok: true };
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
    return db.prepare("SELECT id,name,email,phone,role,verified,created FROM users WHERE role='receiver' ORDER BY verified, id DESC").all();
  });
  route('POST', '/api/admin/users/:id/verify', ({ user, params, body }) => {
    need(user, 'admin');
    db.prepare("UPDATE users SET verified=? WHERE id=? AND role='receiver'").run(body.verified ? 1 : 0, params.id);
    broadcast('update', { type: 'user', action: 'verified' });
    return { ok: true };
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
    req.on('data', (c) => { size += c.length; if (size > 100000) { reject(new HttpError(413, 'Request too large')); req.destroy(); } else chunks.push(c); });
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
          return send(res, 200, await h({ req, res, user, body, params: match.groups || {} }));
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
