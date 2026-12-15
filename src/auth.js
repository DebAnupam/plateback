const crypto = require('node:crypto');

const hashPw = (pw) => {
  const salt = crypto.randomBytes(16);
  return salt.toString('hex') + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
};
const checkPw = (pw, stored) => {
  const [s, h] = stored.split(':');
  const a = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 64);
  return crypto.timingSafeEqual(a, Buffer.from(h, 'hex'));
};
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const WEEK = 7 * 24 * 3600 * 1000;

const USER_FIELDS = `u.id,u.name,u.email,u.phone,u.role,u.verified,
  u.org_type,u.reg_number,u.org_address,u.proof_url,u.org_about,
  u.proof_doc_name,u.proof_doc_mime,(u.proof_doc_data IS NOT NULL) AS has_proof_doc,
  u.verify_status,u.admin_note,u.proof_updated_at,u.alert_areas`;

function createUser(db, {
  name, email, phone = null, password, role, verified = 0,
  org_type = null, reg_number = null, org_address = null, proof_url = null,
  org_about = null, proof_doc_name = null, proof_doc_mime = null, proof_doc_data = null,
  verify_status = null, proof_updated_at = null, alert_areas = 'ALL',
}) {
  const status = verify_status || (verified ? 'approved' : (reg_number || proof_doc_data ? 'pending_review' : 'unverified'));
  const r = db.prepare(`INSERT INTO users(
    name,email,phone,pw,role,verified,created,
    org_type,reg_number,org_address,proof_url,org_about,
    proof_doc_name,proof_doc_mime,proof_doc_data,verify_status,proof_updated_at,alert_areas
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(
      name, email.toLowerCase(), phone, hashPw(password), role, verified, Date.now(),
      org_type, reg_number, org_address, proof_url, org_about,
      proof_doc_name, proof_doc_mime, proof_doc_data, status, proof_updated_at, alert_areas
    );
  return Number(r.lastInsertRowid);
}

function getPublicUser(db, id) {
  return db.prepare(`SELECT ${USER_FIELDS} FROM users u WHERE u.id=?`).get(id) || null;
}

function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(sha(token), userId, Date.now() + WEEK);
  return token;
}

function userFromToken(db, token) {
  if (!token) return null;
  return db.prepare(`SELECT ${USER_FIELDS} FROM sessions s
    JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?`).get(sha(token), Date.now()) || null;
}

const destroySession = (db, token) => db.prepare('DELETE FROM sessions WHERE token=?').run(sha(token));
const destroyUserSessions = (db, userId) => db.prepare('DELETE FROM sessions WHERE user_id=?').run(userId);
const purgeExpiredSessions = (db) => db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());

module.exports = {
  hashPw, checkPw, createUser, getPublicUser, createSession, userFromToken,
  destroySession, destroyUserSessions, purgeExpiredSessions, WEEK, USER_FIELDS,
};
