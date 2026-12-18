const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { open } = require('./src/db');
const auth = require('./src/auth');

const PUBLIC = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
};
const DIETARY = new Set(['veg', 'nonveg', 'jain', 'packaged']);
const ALLERGENS = new Set(['dairy', 'nuts', 'gluten', 'egg', 'soy']);
const ORG_TYPES = new Set(['Registered NGO / Trust', 'Charitable Society', 'Student Volunteer Club', 'Community Kitchen / Shelter']);
const PROOF_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);
const PHOTO_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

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

const parsePhoto = (dataUrl) => {
  if (!dataUrl) return { photo_mime: null, photo_data: null };
  const m = /^data:(image\/png|image\/jpeg|image\/webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl));
  if (!m || !PHOTO_MIMES.has(m[1])) fail(400, 'Food photo must be a PNG, JPG, or WEBP image');
  const bytes = Buffer.from(m[2], 'base64');
  if (!bytes.length || bytes.length > 450 * 1024) fail(400, 'Food photo must be under 450 KB');
  return { photo_mime: m[1], photo_data: String(dataUrl) };
};

const parseAlertAreas = (val) => {
  if (!val || val === 'ALL') return 'ALL';
  const list = (Array.isArray(val) ? val : String(val).split(','))
    .map((s) => s.trim())
    .filter((a) => AREAS[a]);
  return list.length ? [...new Set(list)].join(',') : 'ALL';
};

function notifyTelegram(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return;
  fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text }),
  }).catch(() => {});
}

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

  const logAudit = (actorId, action, targetType, targetId, detail = null) => {
    db.prepare('INSERT INTO audit_logs(actor_id,action,target_type,target_id,detail,created) VALUES(?,?,?,?,?,?)')
      .run(actorId, action, targetType, targetId, detail, Date.now());
  };

  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch {}
      throw e;
    }
  };

  const toView = (l, showAddress, showHandover = false, showPin = false) => ({
    id: l.id,
    food: l.food,
    servings: l.servings,
    total_servings: l.total_servings || l.servings,
    area: l.area,
    lat: l.lat,
    lng: l.lng,
    address: showAddress ? l.address : null,
    donor: l.donor_name,
    receiver: l.receiver_name || null,
    expires: l.expires,
    created: l.created,
    dietary: l.dietary || 'veg',
    notes: l.notes || null,
    allergens: l.allergens ? l.allergens.split(',').filter(Boolean) : [],
    cooked_at: l.cooked_at || null,
    safety_confirmed: Boolean(l.safety_confirmed ?? 1),
    has_photo: Boolean(l.has_photo),
    donor_rating: l.donor_rating ?? null,
    donor_rating_count: l.donor_rating_count || 0,
    rating: l.rating_stars ? { stars: l.rating_stars, comment: l.rating_comment || '' } : null,
    pickup_code: showPin ? (l.pickup_code || null) : null,
    donor_phone: showHandover ? (l.donor_phone || null) : null,
    receiver_phone: showHandover ? (l.receiver_phone || null) : null,
    status: l.status === 'available' && l.expires < Date.now() ? 'expired' : l.status,
  });

  const BASE = `SELECT l.*, d.name donor_name, d.phone donor_phone, r.name receiver_name, r.phone receiver_phone,
    (l.photo_data IS NOT NULL) AS has_photo,
    rt.stars rating_stars, rt.comment rating_comment,
    (SELECT ROUND(AVG(stars), 1) FROM ratings WHERE donor_id=l.donor_id) donor_rating,
    (SELECT COUNT(*) FROM ratings WHERE donor_id=l.donor_id) donor_rating_count
    FROM listings l
    JOIN users d ON d.id=l.donor_id LEFT JOIN users r ON r.id=l.receiver_id
    LEFT JOIN ratings rt ON rt.listing_id=l.id`;

  const need = (u, ...roles) => { if (!u) fail(401, 'Please log in'); if (!roles.includes(u.role)) fail(403, 'Not allowed for your role'); };

  const clientIp = (req) => {
    if (process.env.TRUST_PROXY === '1') {
      const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      if (fwd) return fwd;
    }
    return req.socket.remoteAddress || 'unknown';
  };

  route('GET', '/api/health', () => {
    db.prepare('SELECT 1').get();
    return { ok: true, db: 'ok', uptime: Math.round(process.uptime()) };
  });

  route('GET', '/api/areas', () => AREAS);

  route('GET', '/api/stats', () => {
    const now = Date.now();
    const meals = db.prepare("SELECT COALESCE(SUM(servings),0) n FROM claims WHERE status='picked'").get().n;
    const live = db.prepare("SELECT COUNT(*) n FROM listings WHERE status='available' AND expires>? AND servings>0").get(now).n;
    const donors = db.prepare('SELECT COUNT(DISTINCT donor_id) n FROM listings').get().n;
    const pickups = db.prepare("SELECT COUNT(*) n FROM claims WHERE status='picked'").get().n;
    const waste_kg = Math.round(meals * 0.4 * 10) / 10;
    const co2_kg = Math.round(meals * 1.0 * 10) / 10;
    return { meals, live, donors, pickups, waste_kg, co2_kg };
  });

  route('GET', '/api/my/certificate', ({ user }) => {
    need(user, 'donor', 'receiver');
    let row;
    if (user.role === 'donor') {
      row = db.prepare(`
        SELECT COUNT(c.id) pickups, COALESCE(SUM(c.servings),0) meals,
          (SELECT ROUND(AVG(stars),1) FROM ratings WHERE donor_id=?) rating
        FROM claims c JOIN listings l ON l.id=c.listing_id
        WHERE l.donor_id=? AND c.status='picked'
      `).get(user.id, user.id);
    } else {
      row = db.prepare(`
        SELECT COUNT(id) pickups, COALESCE(SUM(servings),0) meals
        FROM claims WHERE receiver_id=? AND status='picked'
      `).get(user.id);
    }
    const meals = Number(row?.meals || 0);
    return {
      name: user.name,
      role: user.role,
      verified: Boolean(user.verified),
      meals,
      pickups: Number(row?.pickups || 0),
      waste_kg: Math.round(meals * 0.4 * 10) / 10,
      co2_kg: Math.round(meals * 1.0 * 10) / 10,
      rating: row?.rating ?? null,
      certificate_id: `PB-${user.role === 'donor' ? 'D' : 'R'}${user.id}-${new Date().getFullYear()}`,
      issued_at: Date.now(),
    };
  });

  route('GET', '/api/impact', () => {
    const now = Date.now();
    const topDonors = db.prepare(`
      SELECT u.name, COUNT(c.id) pickups, COALESCE(SUM(c.servings),0) meals,
        (SELECT ROUND(AVG(stars),1) FROM ratings WHERE donor_id=u.id) rating,
        (SELECT COUNT(*) FROM ratings WHERE donor_id=u.id) rating_count
      FROM users u
      JOIN listings l ON l.donor_id=u.id
      JOIN claims c ON c.listing_id=l.id AND c.status='picked'
      GROUP BY u.id ORDER BY meals DESC LIMIT 5
    `).all();
    const topReceivers = db.prepare(`
      SELECT u.name, COUNT(c.id) pickups, COALESCE(SUM(c.servings),0) meals
      FROM users u JOIN claims c ON c.receiver_id=u.id
      WHERE c.status='picked'
      GROUP BY u.id ORDER BY meals DESC LIMIT 5
    `).all();
    const byArea = db.prepare(`
      SELECT l.area,
        COALESCE((SELECT SUM(c.servings) FROM claims c JOIN listings l2 ON l2.id=c.listing_id WHERE l2.area=l.area AND c.status='picked'),0) meals,
        COALESCE(SUM(CASE WHEN l.status='available' AND l.expires>? AND l.servings>0 THEN 1 ELSE 0 END),0) live
      FROM listings l GROUP BY l.area ORDER BY meals DESC, live DESC
    `).all(now);
    return { topDonors, topReceivers, byArea };
  });

  route('GET', '/api/me', ({ user }) => ({ user }));

  route('POST', '/api/me', ({ user, body }) => {
    if (!user) fail(401, 'Please log in');
    const name = body.name ? str(String(body.name), 2, 80, 'Name') : user.name;
    const phone = body.phone ? str(String(body.phone), 10, 15, 'Phone number') : user.phone;
    const alert_areas = body.alert_areas !== undefined ? parseAlertAreas(body.alert_areas) : (user.alert_areas || 'ALL');
    if (body.new_password) {
      const row = db.prepare('SELECT pw FROM users WHERE id=?').get(user.id);
      if (!auth.checkPw(String(body.current_password || ''), row.pw)) fail(401, 'Current password is incorrect');
      const nextPw = str(String(body.new_password), 8, 100, 'New password');
      db.prepare('UPDATE users SET name=?, phone=?, alert_areas=?, pw=? WHERE id=?')
        .run(name, phone, alert_areas, auth.hashPw(nextPw), user.id);
    } else {
      db.prepare('UPDATE users SET name=?, phone=?, alert_areas=? WHERE id=?').run(name, phone, alert_areas, user.id);
    }
    return { user: auth.getPublicUser(db, user.id) };
  });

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
    const ip = clientIp(req);
    const a = attempts.get(ip) || { n: 0, t: Date.now() };
    if (Date.now() - a.t > 15 * 60000) { a.n = 0; a.t = Date.now(); }
    if (a.n >= 10) fail(429, 'Too many attempts. Try again in a few minutes');
    const u = db.prepare('SELECT * FROM users WHERE email=?').get(String(body.email || '').toLowerCase());
    if (!u || !auth.checkPw(String(body.password || ''), u.pw)) { a.n++; attempts.set(ip, a); fail(401, 'Wrong email or password'); }
    attempts.delete(ip);
    setSession(res, auth.createSession(db, u.id));
    return { user: auth.getPublicUser(db, u.id) };
  });

  route('POST', '/api/logout', ({ req, res }) => {
    const t = cookie(req).sid; if (t) auth.destroySession(db, t);
    res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    return { ok: true };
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

  const releaseExpiredClaims = () => {
    const now = Date.now();
    const released = tx(() => {
      const stale = db.prepare(`
        SELECT c.id, c.listing_id, c.servings, l.expires
        FROM claims c JOIN listings l ON l.id=c.listing_id
        WHERE c.status='claimed' AND c.pickup_deadline IS NOT NULL AND c.pickup_deadline<?
      `).all(now);
      if (!stale.length) return 0;
      for (const c of stale) {
        db.prepare("UPDATE claims SET status='released' WHERE id=?").run(c.id);
        if (c.expires > now) {
          db.prepare("UPDATE listings SET servings=servings+?, status='available', receiver_id=NULL, claimed_at=NULL, pickup_code=NULL WHERE id=?")
            .run(c.servings, c.listing_id);
        }
      }
      return stale.length;
    });
    if (released > 0) broadcast('update', { type: 'listing', action: 'auto_released' });
    return released;
  };

  // Browse live listings. Exact pickup address is only shown to verified receivers.
  route('GET', '/api/listings', ({ user }) => {
    need(user, 'receiver', 'admin', 'donor');
    releaseExpiredClaims();
    const show = user.role === 'admin' || (user.role === 'receiver' && user.verified);
    return db.prepare(BASE + " WHERE l.status='available' AND l.expires>? AND l.servings>0 ORDER BY l.expires")
      .all(Date.now())
      .map((l) => toView(l, show, false, false));
  });

  route('GET', '/api/listings/:id/photo', ({ user, params, res }) => {
    if (!user) fail(401, 'Please log in');
    const row = db.prepare('SELECT photo_mime, photo_data FROM listings WHERE id=?').get(params.id);
    if (!row || !row.photo_data || !PHOTO_MIMES.has(row.photo_mime)) fail(404, 'No photo');
    const idx = row.photo_data.indexOf(',');
    const buf = Buffer.from(row.photo_data.slice(idx + 1), 'base64');
    res.writeHead(200, {
      'Content-Type': row.photo_mime,
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, max-age=300',
    });
    res.end(buf);
  });

  route('POST', '/api/listings', ({ user, body }) => {
    need(user, 'donor');
    if (body.safety_confirmed === false) fail(400, 'Please confirm the food safety declaration');
    const area = body.area; if (!AREAS[area]) fail(400, 'Choose a valid area');
    const food = str(body.food, 2, 120, 'Food description');
    const servings = Math.round(num(body.servings, 1, 1000, 'Servings'));
    const address = str(body.address, 2, 160, 'Pickup spot');
    const hours = num(body.hours, 0.5, 12, 'Hours');
    const dietary = body.dietary ? String(body.dietary) : 'veg';
    if (!DIETARY.has(dietary)) fail(400, 'Choose a valid dietary tag');
    const notes = body.notes && String(body.notes).trim() ? str(String(body.notes), 1, 200, 'Pickup notes') : null;
    const cooked_at = body.cooked_at && String(body.cooked_at).trim() ? str(String(body.cooked_at), 1, 40, 'Prepared time') : null;
    const allergens = Array.isArray(body.allergens)
      ? body.allergens.map((a) => String(a).trim()).filter((a) => ALLERGENS.has(a)).join(',')
      : (body.allergens ? String(body.allergens).split(',').map((a) => a.trim()).filter((a) => ALLERGENS.has(a)).join(',') : null);
    const { photo_mime, photo_data } = parsePhoto(body.photo_data);
    const lat = body.lat == null ? AREAS[area][0] : num(body.lat, -90, 90, 'Latitude');
    const lng = body.lng == null ? AREAS[area][1] : num(body.lng, -180, 180, 'Longitude');

    const r = db.prepare(`INSERT INTO listings(
      donor_id,food,servings,total_servings,area,address,lat,lng,expires,created,dietary,notes,photo_mime,photo_data,allergens,cooked_at,safety_confirmed
    ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)`)
      .run(user.id, food, servings, servings, area, address, lat, lng, Date.now() + hours * 3600000, Date.now(), dietary, notes, photo_mime, photo_data, allergens || null, cooked_at);

    broadcast('update', { type: 'listing', action: 'created', area, food, servings });
    notifyTelegram(`🍲 New food on Plateback (${area}): ${food} — ${servings} servings. Safe for ${hours}h.`);
    return toView(db.prepare(BASE + ' WHERE l.id=?').get(Number(r.lastInsertRowid)), true, false, false);
  });

  route('GET', '/api/my/listings', ({ user }) => {
    need(user, 'donor');
    releaseExpiredClaims();
    const list = db.prepare(BASE + ' WHERE l.donor_id=? ORDER BY l.id DESC').all(user.id);
    const claimStmt = db.prepare(`
      SELECT c.*, u.name receiver_name, u.phone receiver_phone
      FROM claims c JOIN users u ON u.id=c.receiver_id
      WHERE c.listing_id=? AND c.status IN ('claimed','picked') ORDER BY c.id DESC
    `);
    return list.map((l) => {
      const view = toView(l, true, Boolean(l.receiver_id), true);
      view.claims = claimStmt.all(l.id);
      return view;
    });
  });

  route('GET', '/api/my/claims', ({ user }) => {
    need(user, 'receiver');
    releaseExpiredClaims();
    const rows = db.prepare(`
      SELECT c.id claim_id, c.servings claimed_servings, c.status claim_status,
        c.pass_token, c.pickup_deadline,
        c.volunteer_name, c.volunteer_phone, c.claimed_at, c.picked_at,
        l.id, l.food, l.area, l.address, l.lat, l.lng, l.expires, l.created,
        l.dietary, l.notes, l.allergens, l.cooked_at, (l.photo_data IS NOT NULL) AS has_photo,
        d.name donor_name, d.phone donor_phone,
        rt.stars rating_stars, rt.comment rating_comment
      FROM claims c
      JOIN listings l ON l.id=c.listing_id
      JOIN users d ON d.id=l.donor_id
      LEFT JOIN ratings rt ON rt.listing_id=l.id AND rt.receiver_id=c.receiver_id
      WHERE c.receiver_id=? AND c.status IN ('claimed','picked')
      ORDER BY c.claimed_at DESC
    `).all(user.id);
    return rows.map((r) => ({
      id: r.id,
      claim_id: r.claim_id,
      pass_token: r.pass_token,
      pickup_deadline: r.pickup_deadline,
      food: r.food,
      servings: r.claimed_servings,
      area: r.area,
      address: r.address,
      lat: r.lat,
      lng: r.lng,
      expires: r.expires,
      created: r.created,
      dietary: r.dietary || 'veg',
      notes: r.notes || null,
      allergens: r.allergens ? r.allergens.split(',').filter(Boolean) : [],
      cooked_at: r.cooked_at || null,
      has_photo: Boolean(r.has_photo),
      donor: r.donor_name,
      donor_phone: r.donor_phone,
      volunteer_name: r.volunteer_name || null,
      volunteer_phone: r.volunteer_phone || null,
      status: r.claim_status,
      rating: r.rating_stars ? { stars: r.rating_stars, comment: r.rating_comment || '' } : null,
    }));
  });

  route('POST', '/api/listings/:id/claim', ({ user, params, body }) => {
    need(user, 'receiver');
    if (!user.verified) fail(403, 'Your organisation is waiting for admin approval');
    releaseExpiredClaims();
    const volName = body.volunteer_name && String(body.volunteer_name).trim() ? str(String(body.volunteer_name), 2, 80, 'Volunteer name') : null;
    const volPhone = body.volunteer_phone && String(body.volunteer_phone).trim() ? str(String(body.volunteer_phone), 10, 15, 'Volunteer phone') : null;
    const etaMins = body.eta_mins == null ? 45 : Math.round(num(body.eta_mins, 15, 180, 'Pickup ETA'));

    const result = tx(() => {
      const l = db.prepare('SELECT * FROM listings WHERE id=?').get(params.id);
      if (!l || l.status !== 'available' || l.expires <= Date.now() || l.servings <= 0) {
        fail(409, 'This listing was just claimed or has expired');
      }
      const qty = body.servings == null ? l.servings : Math.round(num(body.servings, 1, l.servings, 'Servings to claim'));
      const rem = l.servings - qty;
      const nextStatus = rem === 0 ? 'claimed' : 'available';
      const code = String(crypto.randomInt(1000, 10000));
      const passToken = crypto.randomBytes(16).toString('hex');
      const now = Date.now();
      const deadline = Math.min(l.expires, now + etaMins * 60000);

      db.prepare('UPDATE listings SET servings=?, status=?, receiver_id=?, claimed_at=?, pickup_code=? WHERE id=?')
        .run(rem, nextStatus, user.id, now, code, l.id);
      const cr = db.prepare(`INSERT INTO claims(listing_id,receiver_id,servings,status,pickup_code,pass_token,pickup_deadline,volunteer_name,volunteer_phone,claimed_at)
        VALUES(?,?,?,?,?,?,?,?,?,?)`).run(l.id, user.id, qty, 'claimed', code, passToken, deadline, volName, volPhone, now);

      return { listingId: l.id, claimId: Number(cr.lastInsertRowid), qty, rem, area: l.area, food: l.food, passToken, deadline };
    });

    broadcast('update', { type: 'listing', action: 'claimed', area: result.area, food: result.food, servings: result.qty });
    const row = db.prepare(BASE + ' WHERE l.id=?').get(result.listingId);
    const view = toView(row, true, true, false);
    view.claim_id = result.claimId;
    view.claimed_servings = result.qty;
    view.pass_token = result.passToken;
    view.pickup_deadline = result.deadline;
    return view;
  });

  route('GET', '/api/pass/:token', ({ params }) => {
    releaseExpiredClaims();
    const r = db.prepare(`
      SELECT c.id claim_id, c.servings, c.status, c.pass_token, c.pickup_deadline,
        c.volunteer_name, c.volunteer_phone, c.claimed_at,
        l.id listing_id, l.food, l.area, l.address, l.lat, l.lng, l.expires, l.created,
        l.dietary, l.notes, l.allergens, l.cooked_at, (l.photo_data IS NOT NULL) AS has_photo,
        d.name donor, d.phone donor_phone, ng.name receiver
      FROM claims c
      JOIN listings l ON l.id=c.listing_id
      JOIN users d ON d.id=l.donor_id
      JOIN users ng ON ng.id=c.receiver_id
      WHERE c.pass_token=?
    `).get(params.token);
    if (!r) fail(404, 'Rider pass not found');
    return {
      claim_id: r.claim_id,
      listing_id: r.listing_id,
      servings: r.servings,
      status: r.status,
      pickup_deadline: r.pickup_deadline,
      volunteer_name: r.volunteer_name,
      volunteer_phone: r.volunteer_phone,
      food: r.food,
      area: r.area,
      address: r.address,
      lat: r.lat,
      lng: r.lng,
      expires: r.expires,
      created: r.created,
      dietary: r.dietary || 'veg',
      notes: r.notes || null,
      allergens: r.allergens ? r.allergens.split(',').filter(Boolean) : [],
      cooked_at: r.cooked_at || null,
      has_photo: Boolean(r.has_photo),
      donor: r.donor,
      donor_phone: r.donor_phone,
      receiver: r.receiver,
    };
  });

  route('GET', '/api/pass/:token/photo', ({ params, res }) => {
    const row = db.prepare(`
      SELECT l.photo_mime, l.photo_data
      FROM claims c JOIN listings l ON l.id=c.listing_id
      WHERE c.pass_token=?
    `).get(params.token);
    if (!row || !row.photo_data || !PHOTO_MIMES.has(row.photo_mime)) fail(404, 'No photo');
    const idx = row.photo_data.indexOf(',');
    const buf = Buffer.from(row.photo_data.slice(idx + 1), 'base64');
    res.writeHead(200, { 'Content-Type': row.photo_mime, 'Content-Disposition': 'inline', 'Cache-Control': 'private, max-age=300' });
    res.end(buf);
  });

  route('POST', '/api/pass/:token/pickup', ({ params, body }) => {
    return handlePickup(() => db.prepare("SELECT * FROM claims WHERE pass_token=? AND status='claimed'").get(params.token), body, true);
  });

  route('POST', '/api/claims/:id/volunteer', ({ user, params, body }) => {
    need(user, 'receiver');
    const vName = str(body.volunteer_name || '', 2, 80, 'Volunteer name');
    const vPhone = str(body.volunteer_phone || '', 10, 15, 'Volunteer phone');
    const r = db.prepare("UPDATE claims SET volunteer_name=?, volunteer_phone=? WHERE id=? AND receiver_id=? AND status='claimed'")
      .run(vName, vPhone, params.id, user.id);
    if (!r.changes) fail(404, 'Active claim not found');
    broadcast('update', { type: 'claim', action: 'volunteer_assigned' });
    return { ok: true, volunteer_name: vName, volunteer_phone: vPhone };
  });

  const handleUnclaim = (user, claimLookup) => {
    const info = tx(() => {
      const c = claimLookup();
      if (!c) fail(409, 'Cannot release this claim');
      const l = db.prepare('SELECT id, expires, status FROM listings WHERE id=?').get(c.listing_id);
      if (!l || l.expires <= Date.now()) fail(409, 'Cannot release an expired listing');
      db.prepare("UPDATE claims SET status='released' WHERE id=?").run(c.id);
      db.prepare("UPDATE listings SET servings=servings+?, status='available', receiver_id=NULL, claimed_at=NULL, pickup_code=NULL WHERE id=?")
        .run(c.servings, l.id);
      return { listingId: l.id };
    });
    broadcast('update', { type: 'listing', action: 'released' });
    return { ok: true, listing_id: info.listingId };
  };

  route('POST', '/api/claims/:id/unclaim', ({ user, params }) => {
    need(user, 'receiver');
    return handleUnclaim(user, () => db.prepare("SELECT * FROM claims WHERE id=? AND receiver_id=? AND status='claimed'").get(params.id, user.id));
  });
  route('POST', '/api/listings/:id/unclaim', ({ user, params }) => {
    need(user, 'receiver');
    return handleUnclaim(user, () => db.prepare("SELECT * FROM claims WHERE listing_id=? AND receiver_id=? AND status='claimed' ORDER BY id DESC").get(params.id, user.id));
  });

  const handlePickup = (claimLookup, body, requirePin = true) => {
    tx(() => {
      const c = claimLookup();
      if (!c) fail(409, 'Nothing to mark as picked up');
      if (requirePin) {
        const entered = String(body.code || '').trim();
        if (!entered || entered !== c.pickup_code) fail(403, 'Invalid 4-digit Handover PIN from donor');
      }
      const now = Date.now();
      db.prepare("UPDATE claims SET status='picked', picked_at=? WHERE id=?").run(now, c.id);
      const l = db.prepare('SELECT servings FROM listings WHERE id=?').get(c.listing_id);
      const openClaims = db.prepare("SELECT COUNT(*) n FROM claims WHERE listing_id=? AND status='claimed'").get(c.listing_id).n;
      if (l && l.servings === 0 && openClaims === 0) {
        db.prepare("UPDATE listings SET status='picked', picked_at=? WHERE id=?").run(now, c.listing_id);
      }
    });
    broadcast('update', { type: 'listing', action: 'picked' });
    return { ok: true };
  };

  route('POST', '/api/claims/:id/pickup', ({ user, params, body }) => {
    need(user, 'receiver');
    return handlePickup(() => db.prepare("SELECT * FROM claims WHERE id=? AND receiver_id=? AND status='claimed'").get(params.id, user.id), body, true);
  });
  route('POST', '/api/listings/:id/pickup', ({ user, params, body }) => {
    need(user, 'receiver');
    return handlePickup(() => db.prepare("SELECT * FROM claims WHERE listing_id=? AND receiver_id=? AND status='claimed' ORDER BY id DESC").get(params.id, user.id), body, true);
  });
  route('POST', '/api/claims/:id/donor-handover', ({ user, params }) => {
    need(user, 'donor');
    return handlePickup(() => db.prepare(`
      SELECT c.* FROM claims c JOIN listings l ON l.id=c.listing_id
      WHERE c.id=? AND l.donor_id=? AND c.status='claimed'
    `).get(params.id, user.id), {}, false);
  });

  route('POST', '/api/listings/:id/rate', ({ user, params, body }) => {
    need(user, 'receiver');
    const stars = Math.round(num(body.stars, 1, 5, 'Rating'));
    const comment = body.comment && String(body.comment).trim() ? str(String(body.comment), 1, 240, 'Feedback') : null;
    const l = db.prepare('SELECT id, donor_id FROM listings WHERE id=?').get(params.id);
    const pickedClaim = db.prepare("SELECT id FROM claims WHERE listing_id=? AND receiver_id=? AND status='picked'").get(params.id, user.id);
    if (!l || !pickedClaim) fail(409, 'Only completed pickups you claimed can be rated');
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
    const r = db.prepare("UPDATE listings SET status='cancelled' WHERE id=? AND donor_id=? AND status='available' AND servings=total_servings").run(params.id, user.id);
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
    logAudit(user.id, verified ? 'approve_ngo' : 'revoke_or_request_changes', 'user', Number(params.id), note || status);
    broadcast('update', { type: 'user', action: 'verified' });
    return { ok: true, verify_status: status };
  });

  route('POST', '/api/admin/users/:id/reset-password', ({ user, params }) => {
    need(user, 'admin');
    const target = db.prepare('SELECT id, role FROM users WHERE id=?').get(params.id);
    if (!target || target.role === 'admin') fail(404, 'User not found');
    const tempPassword = crypto.randomBytes(8).toString('base64url').slice(0, 10);
    db.prepare('UPDATE users SET pw=? WHERE id=?').run(auth.hashPw(tempPassword), target.id);
    auth.destroyUserSessions(db, target.id);
    logAudit(user.id, 'reset_password', 'user', target.id, 'Issued temporary password');
    return { ok: true, temp_password: tempPassword };
  });

  route('GET', '/api/admin/listings', ({ user }) => {
    need(user, 'admin');
    return db.prepare(BASE + ' ORDER BY l.id DESC LIMIT 200').all().map((l) => toView(l, true, true, true));
  });

  route('DELETE', '/api/admin/listings/:id', ({ user, params }) => {
    need(user, 'admin');
    db.prepare("UPDATE listings SET status='cancelled' WHERE id=? AND status IN ('available','claimed')").run(params.id);
    logAudit(user.id, 'remove_listing', 'listing', Number(params.id), 'Removed by admin');
    broadcast('update', { type: 'listing', action: 'removed' });
    return { ok: true };
  });

  route('GET', '/api/admin/audit', ({ user }) => {
    need(user, 'admin');
    return db.prepare(`
      SELECT a.*, u.name actor_name
      FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id
      ORDER BY a.id DESC LIMIT 50
    `).all();
  });

  route('GET', '/api/admin/backup', ({ user, res }) => {
    need(user, 'admin');
    const users = db.prepare(`SELECT ${auth.USER_FIELDS}, u.created FROM users u ORDER BY u.id`).all();
    const listings = db.prepare(`SELECT id,donor_id,food,servings,total_servings,area,address,lat,lng,expires,status,receiver_id,claimed_at,picked_at,created,dietary,notes,allergens,cooked_at,safety_confirmed,(photo_data IS NOT NULL) AS has_photo FROM listings ORDER BY id`).all();
    logAudit(user.id, 'backup_export', 'system', 0, `Exported ${listings.length} listings, ${users.length} users`);
    const payload = {
      exported_at: new Date().toISOString(),
      users,
      listings,
      claims: db.prepare('SELECT id,listing_id,receiver_id,servings,status,volunteer_name,volunteer_phone,pickup_deadline,claimed_at,picked_at FROM claims ORDER BY id').all(),
      ratings: db.prepare('SELECT * FROM ratings ORDER BY id').all(),
      audit_logs: db.prepare('SELECT * FROM audit_logs ORDER BY id').all(),
    };
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="plateback-backup-${new Date().toISOString().slice(0, 10)}.json"`,
      'Cache-Control': 'private, no-store',
    });
    res.end(JSON.stringify(payload, null, 2));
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
    req.on('data', (c) => { size += c.length; if (size > 1500000) { reject(new HttpError(413, 'Request too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks)) : {}); } catch { reject(new HttpError(400, 'Invalid JSON')); } });
  });

  const heartbeat = setInterval(() => {
    for (const c of sseClients) {
      try { c.write(': ping\n\n'); } catch { sseClients.delete(c); }
    }
    try { auth.purgeExpiredSessions(db); } catch {}
    try { releaseExpiredClaims(); } catch {}
    const cutoff = Date.now() - 15 * 60000;
    for (const [ip, a] of attempts) {
      if (a.t < cutoff) attempts.delete(ip);
    }
  }, 25000);
  heartbeat.unref();

  const CSP = [
    "default-src 'self'",
    "script-src 'self' https://unpkg.com",
    "style-src 'self' 'unsafe-inline' https://unpkg.com https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://*.tile.openstreetmap.org https://unpkg.com",
    "connect-src 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Content-Security-Policy', CSP);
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
      const rel = /^\/pass\/[a-f0-9]+$/i.test(url.pathname) ? 'index.html' : (url.pathname === '/' ? 'index.html' : url.pathname);
      const file = path.normalize(path.join(PUBLIC, rel));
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
