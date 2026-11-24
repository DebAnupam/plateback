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

function createUser(db, { name, email, phone = null, password, role, verified = 0 }) {
  const r = db.prepare('INSERT INTO users(name,email,phone,pw,role,verified,created) VALUES(?,?,?,?,?,?,?)')
    .run(name, email.toLowerCase(), phone, hashPw(password), role, verified, Date.now());
  return Number(r.lastInsertRowid);
}
function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(sha(token), userId, Date.now() + WEEK);
  return token;
}
function userFromToken(db, token) {
  if (!token) return null;
  return db.prepare(`SELECT u.id,u.name,u.email,u.phone,u.role,u.verified FROM sessions s
    JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?`).get(sha(token), Date.now()) || null;
}
const destroySession = (db, token) => db.prepare('DELETE FROM sessions WHERE token=?').run(sha(token));

module.exports = { hashPw, checkPw, createUser, createSession, userFromToken, destroySession, WEEK };
